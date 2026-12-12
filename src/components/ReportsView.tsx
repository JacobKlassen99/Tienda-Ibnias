import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Calendar,
  ChevronDown,
  ChevronRight,
  Edit3,
  FileSpreadsheet,
  Filter,
  Gift,
  Loader2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  BackendOptions,
  GeneralSyncModule,
  RegistroItem,
  RegistroOrigen,
  UserRole,
  WriteStatus,
} from '../types';
import {
  authorizeRecord,
  deleteRecord,
  deleteRecordWithAuth,
  GENERAL_SHEET_TO_SYNC_MODULE,
  getModuleExpectedColumnCount,
  isAmbiguousWriteResponse,
  roundMoney2,
  updateRecord,
  updateRecordWithAuth,
} from '../api';
import { verifyGeneralWriteOutcome } from '../sync/syncService';
import { WriteStatusNotice } from './WriteStatusNotice';
import {
  exportToExcel,
  formatBs,
  formatDateES,
  formatNumber,
  MONTH_NAMES_ES,
  parseInputNumber,
  translateAdminError,
} from '../utils/adminFormat';
import { usePwaUpdateGuard } from '../utils/pwaUpdateGuard';
import {
  getLocalTodayCalendarISO,
  parseCalendarDate,
  toCalendarDMY,
  toCalendarISO,
  toCalendarKey,
} from '../utils/calendarDate';
import {
  ALL_ORIGEN_TAB_META,
  GENERAL_MODULES_META,
  getModuleMetaByHoja,
  getModuleMetaByOrigen,
} from '../utils/generalModules';
import { CustomSelect } from './CustomSelect';
import { IdentityConfirmModal } from './IdentityConfirmModal';
import { PrintableDocument, PrintDocumentModal } from './admin/PrintDocumentModal';
import { AdminShareMenuButton } from './admin/AdminShareMenuButton';
import {
  BACK_PRIORITY,
  useRegisterBackModal,
  useRegisterBackScreen,
} from '../hooks/useBackNavigation';

interface ReportsViewProps {
  token: string | null;
  role: UserRole | null;
  records: RegistroItem[];
  moduleOptions: BackendOptions;
  initialLoading: boolean;
  refreshing: boolean;
  isOnline: boolean;
  onRefresh: () => Promise<boolean> | void;
  onSyncModule: (module: GeneralSyncModule) => Promise<boolean>;
  onReconcileEditedRecord?: (
    hoja: string,
    row: number,
    newValores: (string | number)[]
  ) => Promise<void> | void;
  onReconcileDeletedRecord?: (hoja: string, row: number) => Promise<void> | void;
  onSuccessToast: (msg: string) => void;
  onErrorToast: (msg: string) => void;
  onSessionExpired: () => void;
}

const VIRTUAL_THRESHOLD = 80;
const VIRTUAL_OVERSCAN = 10;

function parseRecordDate(
  fechaStr: string | number
): { year: number; month: number; day: number } | null {
  return parseCalendarDate(fechaStr);
}

function getRecordTimestamp(fechaStr: string): number {
  return toCalendarKey(fechaStr);
}

function buildValoresOriginales(record: RegistroItem): (string | number)[] {
  const expectedCols = getModuleExpectedColumnCount(record.hoja);
  if (record.rawValores && record.rawValores.length >= expectedCols) {
    return record.rawValores.slice(0, expectedCols);
  }
  const fechaDMY = toCalendarDMY(record.fecha) || record.fecha;
  if (record.hoja === 'Retiro de inventario') {
    const cant = record.cantidad ?? 1;
    const prec = record.precio ?? record.monto;
    return [fechaDMY, cant, record.producto || '', record.detalle || '', prec, record.monto];
  }
  if (record.hoja === 'Vencidos') {
    const cant = record.cantidad ?? 1;
    const pc = record.precioCompra ?? 0;
    const pv = record.precioVenta ?? 0;
    return [fechaDMY, cant, record.producto || '', pc, pv, record.monto];
  }
  if (record.hoja === 'Bonificaciones') {
    return [fechaDMY, record.producto || '', record.monto];
  }
  return [fechaDMY, record.producto || '', record.detalle || '', record.precio ?? record.monto];
}

function isAuthKeyError(error?: string): boolean {
  if (!error) return false;
  const n = error
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return (
    n.includes('authorizationkey') ||
    n.includes('clave de autorizacion') ||
    n.includes('autorizacion') &&
      (n.includes('expir') || n.includes('vencid') || n.includes('invalid') || n.includes('usad'))
  );
}

function isConcurrentChangeError(error?: string): boolean {
  if (!error) return false;
  const n = error
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return (
    n.includes('modificad') ||
    n.includes('cambio') ||
    n.includes('no coincide') ||
    n.includes('desactualizad') ||
    n.includes('valoresoriginales') ||
    n.includes('fila no existe') ||
    n.includes('concurren')
  );
}

function isSessionExpiredError(error?: string): boolean {
  if (!error) return false;
  const n = error
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return n.includes('sesion') || n.includes('token invalido') || n.includes('token expirado');
}

function sanitizeEditTypingNumeric(raw: string): string {
  if (raw.includes(',') && raw.includes('.')) {
    const parsed = parseInputNumber(raw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return String(parsed);
    }
  }
  return raw.replace(/[^\d.,]/g, '');
}

function handleEditNumericPaste(
  e: React.ClipboardEvent<HTMLInputElement>,
  onValue: (val: string) => void
) {
  const pasted = e.clipboardData?.getData('text');
  if (!pasted) return;
  const parsed = parseInputNumber(pasted);
  if (Number.isFinite(parsed) && parsed >= 0) {
    e.preventDefault();
    onValue(String(parsed));
  }
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  token,
  role,
  records,
  moduleOptions,
  initialLoading,
  refreshing,
  isOnline,
  onRefresh,
  onSyncModule,
  onReconcileEditedRecord,
  onReconcileDeletedRecord,
  onSuccessToast,
  onErrorToast,
  onSessionExpired,
}) => {
  // Filter States
  const [selectedOrigen, setSelectedOrigen] = useState<'todos' | RegistroOrigen>('todos');
  const [periodo, setPeriodo] = useState<'todo' | 'mes' | 'anio'>('todo');
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(new Date().getMonth() + 1);
  const [selectedDetalle, setSelectedDetalle] = useState<string>('todos');
  const [searchQuery, setSearchQuery] = useState('');

  // Filter Modal & Report Views
  const [showFiltersModal, setShowFiltersModal] = useState(false);
  const [showReportView, setShowReportView] = useState(false);
  const [showMobileReportFilters, setShowMobileReportFilters] = useState(false);
  const [expandedReportCategories, setExpandedReportCategories] = useState<Set<string>>(
    () => new Set()
  );
  const [printDoc, setPrintDoc] = useState<PrintableDocument | null>(null);

  // Sync lock while mutating a module (blocks stale row edits/deletes until re-sync finishes)
  const [syncingMutationModule, setSyncingMutationModule] = useState<GeneralSyncModule | null>(null);

  // Identity Confirm Modal state (solicitud obligatoria por cada guardado o eliminación del usuario estándar)
  const [identityModal, setIdentityModal] = useState<{
    open: boolean;
    operation: 'updateRecord' | 'deleteRecord';
    record: RegistroItem | null;
    valoresOriginales: (string | number)[];
    pendingValores?: (string | number)[];
    itemSummary?: string;
    submitting: boolean;
    error: string | null;
  }>({
    open: false,
    operation: 'updateRecord',
    record: null,
    valoresOriginales: [],
    submitting: false,
    error: null,
  });

  // Edit State (nunca almacena authorizationKey; conserva valoresOriginales previos a la edición)
  const [editingItem, setEditingItem] = useState<RegistroItem | null>(null);
  const [editingValoresOriginales, setEditingValoresOriginales] = useState<(string | number)[]>([]);
  const [editForm, setEditForm] = useState<{
    fecha: string;
    producto: string;
    detalle: string;
    cantidad: string;
    precio: string;
    precioCompra: string;
    precioVenta: string;
    monto: string;
  }>({
    fecha: '',
    producto: '',
    detalle: '',
    cantidad: '1',
    precio: '0',
    precioCompra: '0',
    precioVenta: '0',
    monto: '0',
  });
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editWriteStatus, setEditWriteStatus] = useState<WriteStatus>('idle');
  const [editWriteMessage, setEditWriteMessage] = useState<string | null>(null);
  const [editVerifying, setEditVerifying] = useState(false);
  const pendingEditVerifyRef = useRef<(() => Promise<void>) | null>(null);

  // Delete State (nunca almacena authorizationKey)
  const [deletingItem, setDeletingItem] = useState<{
    record: RegistroItem;
    valoresOriginales: (string | number)[];
    label: string;
  } | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteWriteStatus, setDeleteWriteStatus] = useState<WriteStatus>('idle');
  const [deleteWriteMessage, setDeleteWriteMessage] = useState<string | null>(null);
  const [deleteVerifying, setDeleteVerifying] = useState(false);
  const pendingDeleteVerifyRef = useRef<(() => Promise<void>) | null>(null);

  useRegisterBackModal(showFiltersModal, () => setShowFiltersModal(false));
  useRegisterBackModal(
    Boolean(editingItem),
    () => {
      setEditingItem(null);
      setEditingValoresOriginales([]);
    },
    !editSubmitting && !identityModal.submitting
  );
  useRegisterBackModal(
    Boolean(deletingItem),
    () => setDeletingItem(null),
    !deleteSubmitting && !identityModal.submitting
  );
  useRegisterBackScreen(showReportView, BACK_PRIORITY.DETAIL, () => setShowReportView(false));

  const hasActiveReportsWork = Boolean(
    editingItem ||
      deletingItem ||
      identityModal.open ||
      editSubmitting ||
      editVerifying ||
      editWriteStatus === 'pending_confirmation' ||
      deleteSubmitting ||
      deleteVerifying ||
      deleteWriteStatus === 'pending_confirmation'
  );

  usePwaUpdateGuard(
    'reports-view-active',
    hasActiveReportsWork,
    'Tienes una edición, eliminación o confirmación en curso. Finaliza antes de actualizar.'
  );

  // Desktop vs Mobile detection & Window-based Virtualization
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const [virtualRange, setVirtualRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: 70,
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Years from centralized records
  const availableYears = useMemo(() => {
    const years = new Set<number>();
    years.add(new Date().getFullYear());
    for (const r of records) {
      const parsed = parseRecordDate(r.fecha);
      if (parsed && parsed.year > 2000 && parsed.year < 2100) {
        years.add(parsed.year);
      }
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [records]);

  // Available details from centralized records
  const availableDetalles = useMemo(() => {
    if (selectedOrigen === 'Bonificaciones') return [];
    const set = new Set<string>();
    for (const r of records) {
      if (r.origen === 'Bonificaciones' || r.hoja === 'Bonificaciones') continue;
      if (selectedOrigen === 'todos' || r.origen === selectedOrigen) {
        if (r.detalle && r.detalle !== 'DETALLE') {
          const trimmed = r.detalle.trim();
          if (trimmed) set.add(trimmed);
        }
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [records, selectedOrigen]);

  // Filtered & Sorted Records (from newest to oldest)
  const filteredRecords = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();

    const list = records.filter((r) => {
      if (selectedOrigen !== 'todos' && r.origen !== selectedOrigen) {
        return false;
      }

      if (periodo !== 'todo') {
        const parsed = parseRecordDate(r.fecha);
        if (!parsed) return false;
        if (parsed.year !== selectedYear) return false;
        if (periodo === 'mes' && parsed.month !== selectedMonth) return false;
      }

      if (selectedDetalle !== 'todos') {
        if (r.origen === 'Bonificaciones' || r.hoja === 'Bonificaciones') return false;
        if (r.detalle !== selectedDetalle) return false;
      }

      if (q) {
        const meta = getModuleMetaByOrigen(r.origen);
        const formattedDate = formatDateES(r.fecha);
        const matchesProd = r.producto ? r.producto.toLowerCase().includes(q) : false;
        const matchesDet = r.detalle ? r.detalle.toLowerCase().includes(q) : false;
        const matchesOrig =
          r.origen.toLowerCase().includes(q) || meta.label.toLowerCase().includes(q);
        const matchesDate = r.fecha.includes(q) || formattedDate.includes(q);
        if (!matchesProd && !matchesDet && !matchesOrig && !matchesDate) return false;
      }

      return true;
    });

    return list.sort((a, b) => {
      const timeA = getRecordTimestamp(a.fecha);
      const timeB = getRecordTimestamp(b.fecha);
      if (timeB !== timeA) return timeB - timeA;
      return b.row - a.row;
    });
  }, [records, selectedOrigen, periodo, selectedYear, selectedMonth, selectedDetalle, searchQuery]);

  // Window-based virtualization for long lists (> VIRTUAL_THRESHOLD)
  const useVirtual = filteredRecords.length > VIRTUAL_THRESHOLD;
  const estimatedRowHeight = isDesktop ? 56 : 84;

  useEffect(() => {
    if (!useVirtual || showReportView) return;

    let rafId: number | null = null;
    const computeWindow = () => {
      rafId = null;
      const container = listContainerRef.current;
      if (!container) return;

      const rect = container.getBoundingClientRect();
      const containerTopDoc = rect.top + window.scrollY;
      const viewportTop = window.scrollY;
      const viewportBottom = viewportTop + window.innerHeight;

      const relativeStart = Math.max(0, viewportTop - containerTopDoc);
      const relativeEnd = Math.max(0, viewportBottom - containerTopDoc);

      const start = Math.max(0, Math.floor(relativeStart / estimatedRowHeight) - VIRTUAL_OVERSCAN);
      const end = Math.min(
        filteredRecords.length,
        Math.ceil(relativeEnd / estimatedRowHeight) + VIRTUAL_OVERSCAN
      );

      setVirtualRange((prev) =>
        prev.start === start && prev.end === end ? prev : { start, end }
      );
    };

    const scheduleCompute = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(computeWindow);
      }
    };

    computeWindow();
    window.addEventListener('scroll', scheduleCompute, { passive: true });
    window.addEventListener('resize', scheduleCompute, { passive: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleCompute);
      window.removeEventListener('resize', scheduleCompute);
    };
  }, [useVirtual, showReportView, filteredRecords.length, estimatedRowHeight]);

  const visibleRecords = useVirtual
    ? filteredRecords.slice(virtualRange.start, virtualRange.end)
    : filteredRecords;
  const topSpacerPx = useVirtual ? virtualRange.start * estimatedRowHeight : 0;
  const bottomSpacerPx = useVirtual
    ? Math.max(0, (filteredRecords.length - virtualRange.end) * estimatedRowHeight)
    : 0;

  // Dynamic Report Calculation (independent of list totals boxes; used only inside Report views & exports)
  const reportData = useMemo(() => {
    interface CategoryReportRow {
      categoria: string;
      inventario: number;
      cajaBanco: number;
      vencidos: number;
      compraConstruccion: number;
      total: number;
      count: number;
    }

    const categoryMap = new Map<string, CategoryReportRow>();
    const moduleTotals = {
      inventario: 0,
      cajaBanco: 0,
      vencidos: 0,
      compraConstruccion: 0,
      total: 0,
      count: 0,
    };
    let bonificacionesTotal = 0;
    let bonificacionesCount = 0;

    const countUpper = (str: string) => (str.match(/[A-ZÁÉÍÓÚÑ]/g) || []).length;

    for (const r of records) {
      if (periodo !== 'todo') {
        const parsed = parseRecordDate(r.fecha);
        if (!parsed) continue;
        if (parsed.year !== selectedYear) continue;
        if (periodo === 'mes' && parsed.month !== selectedMonth) continue;
      }

      const monto = Number(r.monto) || 0;

      if (r.origen === 'Bonificaciones' || r.hoja === 'Bonificaciones') {
        if (selectedOrigen === 'todos' || selectedOrigen === 'Bonificaciones') {
          bonificacionesTotal += monto;
          bonificacionesCount += 1;
        }
        continue;
      }

      if (selectedOrigen !== 'todos' && r.origen !== selectedOrigen) {
        continue;
      }

      const rawDetalle = (r.detalle || '').trim();
      const displayCat =
        rawDetalle && rawDetalle.toUpperCase() !== 'DETALLE' ? rawDetalle : 'Sin categoría';
      const key = displayCat.toLowerCase();

      let entry = categoryMap.get(key);
      if (!entry) {
        entry = {
          categoria: displayCat,
          inventario: 0,
          cajaBanco: 0,
          vencidos: 0,
          compraConstruccion: 0,
          total: 0,
          count: 0,
        };
        categoryMap.set(key, entry);
      } else if (countUpper(displayCat) > countUpper(entry.categoria)) {
        entry.categoria = displayCat;
      }

      if (r.origen === 'Inventario') {
        entry.inventario += monto;
        moduleTotals.inventario += monto;
      } else if (r.origen === 'Efectivo y Banco') {
        entry.cajaBanco += monto;
        moduleTotals.cajaBanco += monto;
      } else if (r.origen === 'Vencidos') {
        entry.vencidos += monto;
        moduleTotals.vencidos += monto;
      } else if (r.origen === 'Compra bienes y Construccion') {
        entry.compraConstruccion += monto;
        moduleTotals.compraConstruccion += monto;
      }

      entry.total += monto;
      entry.count += 1;
      moduleTotals.total += monto;
      moduleTotals.count += 1;
    }

    const rows = Array.from(categoryMap.values()).sort(
      (a, b) => b.total - a.total || a.categoria.localeCompare(b.categoria, 'es')
    );

    const periodLabel =
      periodo === 'todo'
        ? 'Todo el historial'
        : periodo === 'mes'
          ? `${MONTH_NAMES_ES[selectedMonth - 1]} ${selectedYear}`
          : `Año ${selectedYear}`;

    const origenLabel =
      selectedOrigen === 'todos'
        ? ALL_ORIGEN_TAB_META.label
        : getModuleMetaByOrigen(selectedOrigen).label;

    return {
      rows,
      moduleTotals,
      bonificacionesTotal,
      bonificacionesCount,
      periodLabel,
      origenLabel,
    };
  }, [records, selectedOrigen, periodo, selectedYear, selectedMonth]);

  // Reset mobile accordion expansion whenever opening report or changing filters
  useEffect(() => {
    if (showReportView) {
      setExpandedReportCategories(new Set());
    }
  }, [showReportView, selectedOrigen, periodo, selectedYear, selectedMonth]);

  const toggleReportCategory = (cat: string) => {
    setExpandedReportCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  // Resolve category options for Edit Modal
  const getCategoryOptionsForHoja = (hoja: string): string[] => {
    if (hoja === 'Retiro de inventario') return moduleOptions.inventario;
    if (hoja === 'Gastos de Caja y Banco') return moduleOptions.caja;
    if (hoja === 'Compra bienes y Construccion') return moduleOptions.compra;
    return [];
  };

  const openEditFormWithRecord = (record: RegistroItem) => {
    const rawDetalle = (record.detalle || '').trim();
    const opts = getCategoryOptionsForHoja(record.hoja);
    let resolvedDetalle = rawDetalle;

    if (opts.length > 0 && rawDetalle) {
      const exactMatch = opts.find((o) => o === rawDetalle);
      if (exactMatch) {
        resolvedDetalle = exactMatch;
      } else {
        const caseMatch = opts.find((o) => o.toLowerCase() === rawDetalle.toLowerCase());
        if (caseMatch) resolvedDetalle = caseMatch;
      }
    }

    const isoFecha = toCalendarISO(record.fecha);
    const snapshotOriginales = buildValoresOriginales(record);
    setEditingItem(record);
    setEditingValoresOriginales(snapshotOriginales);
    setEditForm({
      fecha: isoFecha,
      producto: record.producto || '',
      detalle: resolvedDetalle,
      cantidad: String(record.cantidad ?? 1),
      precio: String(record.precio ?? record.monto ?? 0),
      precioCompra: String(record.precioCompra ?? 0),
      precioVenta: String(record.precioVenta ?? 0),
      monto: String(record.monto ?? 0),
    });
  };

  const buildDeleteLabel = (record: RegistroItem) => {
    const meta = getModuleMetaByOrigen(record.origen);
    const fechaText = formatDateES(record.fecha);
    return record.origen === 'Bonificaciones'
      ? `${record.producto || 'Bonificación'} — ${formatBs(record.monto)} (${fechaText})`
      : `${record.producto || record.detalle || 'Registro'} — ${formatBs(record.monto)} (${fechaText} · ${meta.label})`;
  };

  const ensureOnlineAction = (): boolean => {
    if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      onErrorToast('Esta operación requiere conexión a Internet.');
      return false;
    }
    return true;
  };

  const syncModuleSafely = async (hoja: string) => {
    const syncMod = GENERAL_SHEET_TO_SYNC_MODULE[hoja];
    if (!syncMod) return;
    setSyncingMutationModule(syncMod);
    try {
      await onSyncModule(syncMod);
    } finally {
      setSyncingMutationModule((prev) => (prev === syncMod ? null : prev));
    }
  };

  const handleStartEdit = (record: RegistroItem) => {
    if (!ensureOnlineAction()) return;
    const syncMod = GENERAL_SHEET_TO_SYNC_MODULE[record.hoja];
    if (syncMod && syncingMutationModule === syncMod) {
      onErrorToast('Actualizando los datos del módulo, espere un momento...');
      return;
    }

    // Siempre abrir primero el modal de edición con los valores originales inmutables.
    // Para usuario estándar, la contraseña se solicita obligatoriamente al pulsar "Guardar cambios".
    setEditWriteStatus('idle');
    setEditWriteMessage(null);
    pendingEditVerifyRef.current = null;
    openEditFormWithRecord(record);
  };

  const handleStartDelete = (record: RegistroItem) => {
    if (!ensureOnlineAction()) return;
    const syncMod = GENERAL_SHEET_TO_SYNC_MODULE[record.hoja];
    if (syncMod && syncingMutationModule === syncMod) {
      onErrorToast('Actualizando los datos del módulo, espere un momento...');
      return;
    }

    setDeleteWriteStatus('idle');
    setDeleteWriteMessage(null);
    pendingDeleteVerifyRef.current = null;
    setDeletingItem({
      record,
      valoresOriginales: buildValoresOriginales(record),
      label: buildDeleteLabel(record),
    });
  };

  // Construye el arreglo exacto de columnas del módulo con fecha calendario DD/MM/YYYY y números JS
  const buildValoresForEditSave = (): (string | number)[] | null => {
    if (!editingItem) return null;
    const { hoja } = editingItem;

    const fechaDMY = toCalendarDMY(editForm.fecha);
    if (!fechaDMY) {
      onErrorToast('Ingrese una fecha calendario válida.');
      return null;
    }

    if (hoja === 'Retiro de inventario') {
      const prod = editForm.producto.trim();
      const det = editForm.detalle.trim();
      if (!prod) {
        onErrorToast('Ingrese el producto retirado.');
        return null;
      }
      if (!det) {
        onErrorToast('Seleccione el detalle.');
        return null;
      }
      const cant = parseInputNumber(editForm.cantidad);
      const prec = parseInputNumber(editForm.precio);
      if (!Number.isFinite(cant) || cant <= 0) {
        onErrorToast('Ingrese una cantidad válida mayor a 0.');
        return null;
      }
      if (!Number.isFinite(prec) || prec < 0) {
        onErrorToast('Ingrese un precio unitario válido.');
        return null;
      }
      const precRounded = roundMoney2(prec);
      const tot = roundMoney2(cant * precRounded);
      return [fechaDMY, cant, prod, det, precRounded, tot];
    }

    if (hoja === 'Gastos de Caja y Banco' || hoja === 'Compra bienes y Construccion') {
      const prod = editForm.producto.trim();
      const det = editForm.detalle.trim();
      if (!prod) {
        onErrorToast('Ingrese el producto o concepto.');
        return null;
      }
      if (!det) {
        onErrorToast('Seleccione el detalle.');
        return null;
      }
      const prec = parseInputNumber(editForm.precio);
      if (!Number.isFinite(prec) || prec < 0) {
        onErrorToast('Ingrese un importe válido.');
        return null;
      }
      return [fechaDMY, prod, det, roundMoney2(prec)];
    }

    if (hoja === 'Vencidos') {
      const prod = editForm.producto.trim();
      if (!prod) {
        onErrorToast('Ingrese el producto vencido.');
        return null;
      }
      const cant = parseInputNumber(editForm.cantidad);
      const pCompra = parseInputNumber(editForm.precioCompra);
      const pVenta = editForm.precioVenta.trim() === '' ? 0 : parseInputNumber(editForm.precioVenta);
      if (!Number.isFinite(cant) || cant <= 0) {
        onErrorToast('Ingrese una cantidad válida mayor a 0.');
        return null;
      }
      if (!Number.isFinite(pCompra) || pCompra < 0) {
        onErrorToast('Ingrese un precio de compra válido.');
        return null;
      }
      if (!Number.isFinite(pVenta) || pVenta < 0) {
        onErrorToast('Ingrese un precio de venta válido.');
        return null;
      }
      const pCompraRounded = roundMoney2(pCompra);
      const pVentaRounded = roundMoney2(pVenta);
      const perdida = roundMoney2((pCompraRounded - pVentaRounded) * cant);
      return [fechaDMY, cant, prod, pCompraRounded, pVentaRounded, perdida];
    }

    if (hoja === 'Bonificaciones') {
      const desc = (editForm.producto || editForm.detalle).trim();
      if (!desc) {
        onErrorToast('Ingrese la descripción de la bonificación.');
        return null;
      }
      const monto = parseInputNumber(editForm.monto);
      if (!Number.isFinite(monto) || monto < 0) {
        onErrorToast('Ingrese un monto válido.');
        return null;
      }
      return [fechaDMY, desc, roundMoney2(monto)];
    }

    return [
      fechaDMY,
      editForm.producto.trim(),
      editForm.detalle.trim(),
      roundMoney2(parseInputNumber(editForm.precio) || 0),
    ];
  };

  const executeEditSaveRequest = async (
    record: RegistroItem,
    valoresOriginales: (string | number)[],
    valores: (string | number)[],
    authKeySingleUse?: string
  ) => {
    if (editSubmitting || editWriteStatus === 'pending_confirmation') return;
    setEditSubmitting(true);
    setEditWriteStatus('saving');
    setEditWriteMessage(null);
    pendingEditVerifyRef.current = null;

    const { hoja, row } = record;
    const runVerification = async () => {
      setEditVerifying(true);
      try {
        const verification = await verifyGeneralWriteOutcome({
          token: token || '',
          hoja,
          mode: 'edit',
          row,
          expectedRawValores: valores,
        });
        if (verification.status === 'persisted') {
          await onReconcileEditedRecord?.(hoja, row, valores);
          await syncModuleSafely(hoja);
          setEditWriteStatus('saved');
          pendingEditVerifyRef.current = null;
          onSuccessToast('Cambios confirmados correctamente.');
          setEditingItem(null);
          setEditingValoresOriginales([]);
          return;
        }
        if (verification.status === 'not_persisted') {
          setEditWriteStatus('error');
          setEditWriteMessage(
            'La modificación no se completó. Puede intentar guardarla nuevamente.'
          );
          pendingEditVerifyRef.current = null;
          return;
        }
        setEditWriteStatus('pending_confirmation');
        setEditWriteMessage(
          'Aún no se pudo confirmar el estado. Pulse «Verificar estado» antes de reintentar.'
        );
      } finally {
        setEditVerifying(false);
      }
    };

    try {
      let res: {
        success: boolean;
        error?: string;
        message?: string;
        timedOut?: boolean;
        ambiguousWrite?: boolean;
      };

      if (role === 'admin') {
        res = await updateRecord(token || '', hoja, row, valores, valoresOriginales);
      } else {
        if (!authKeySingleUse) {
          setEditWriteStatus('idle');
          setIdentityModal({
            open: true,
            operation: 'updateRecord',
            record,
            valoresOriginales,
            pendingValores: valores,
            itemSummary: buildDeleteLabel(record),
            submitting: false,
            error: 'Confirme su contraseña para guardar los cambios.',
          });
          return;
        }
        res = await updateRecordWithAuth({
          token: token || '',
          authorizationKey: authKeySingleUse,
          hoja,
          row,
          valores,
        });
      }

      if (res.success === true) {
        setEditWriteStatus('saved');
        await onReconcileEditedRecord?.(hoja, row, valores);
        await syncModuleSafely(hoja);
        onSuccessToast('Registro actualizado correctamente.');
        setEditingItem(null);
        setEditingValoresOriginales([]);
      } else if (isAmbiguousWriteResponse(res)) {
        setEditWriteStatus('pending_confirmation');
        setEditWriteMessage(
          'La respuesta tardó más de lo esperado. Verificando si los cambios ya se guardaron...'
        );
        pendingEditVerifyRef.current = runVerification;
        await runVerification();
      } else if (isSessionExpiredError(res.error || res.message)) {
        setEditingItem(null);
        setEditingValoresOriginales([]);
        onSessionExpired();
      } else if (role !== 'admin' && isAuthKeyError(res.error || res.message)) {
        // Nunca hacer fallback a add*: conservar formulario intacto y pedir contraseña nuevamente
        setEditWriteStatus('idle');
        setIdentityModal({
          open: true,
          operation: 'updateRecord',
          record,
          valoresOriginales,
          pendingValores: valores,
          itemSummary: buildDeleteLabel(record),
          submitting: false,
          error: translateAdminError(
            res.error || res.message,
            'La autorización no es válida o venció. Confirme su identidad para guardar.'
          ),
        });
      } else if (isConcurrentChangeError(res.error || res.message)) {
        await syncModuleSafely(hoja);
        setEditingItem(null);
        setEditingValoresOriginales([]);
        onErrorToast(
          'El registro cambió recientemente. Se actualizaron los datos; vuelva a intentarlo.'
        );
      } else {
        const msg = translateAdminError(
          res.error || res.message,
          'No se pudo actualizar el registro.'
        );
        setEditWriteStatus('error');
        setEditWriteMessage(msg);
        onErrorToast(msg);
      }
    } catch (err: unknown) {
      const msg = translateAdminError(
        err instanceof Error ? err.message : null,
        'Error al actualizar el registro.'
      );
      setEditWriteStatus('error');
      setEditWriteMessage(msg);
      onErrorToast(msg);
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !editingItem ||
      editSubmitting ||
      editVerifying ||
      editWriteStatus === 'pending_confirmation' ||
      identityModal.submitting
    ) {
      return;
    }
    if (!ensureOnlineAction()) return;

    const valores = buildValoresForEditSave();
    if (!valores) return;

    const originales =
      editingValoresOriginales.length > 0
        ? editingValoresOriginales
        : buildValoresOriginales(editingItem);

    if (role === 'admin') {
      await executeEditSaveRequest(editingItem, originales, valores);
      return;
    }

    // Usuario estándar: pedir contraseña obligatoriamente en CADA guardado (clave de un solo uso)
    setIdentityModal({
      open: true,
      operation: 'updateRecord',
      record: editingItem,
      valoresOriginales: originales,
      pendingValores: valores,
      itemSummary: buildDeleteLabel(editingItem),
      submitting: false,
      error: null,
    });
  };

  const executeDeleteRequest = async (
    record: RegistroItem,
    valoresOriginales: (string | number)[],
    authKeySingleUse?: string
  ) => {
    if (deleteSubmitting || deleteWriteStatus === 'pending_confirmation') return;
    setDeleteSubmitting(true);
    setDeleteWriteStatus('saving');
    setDeleteWriteMessage(null);
    pendingDeleteVerifyRef.current = null;

    const { hoja, row } = record;
    const runVerification = async () => {
      setDeleteVerifying(true);
      try {
        const verification = await verifyGeneralWriteOutcome({
          token: token || '',
          hoja,
          mode: 'delete',
          row,
          expectedRawValores: valoresOriginales,
        });
        if (verification.status === 'persisted') {
          await onReconcileDeletedRecord?.(hoja, row);
          await syncModuleSafely(hoja);
          setDeleteWriteStatus('saved');
          pendingDeleteVerifyRef.current = null;
          onSuccessToast('Eliminación confirmada correctamente.');
          setDeletingItem(null);
          return;
        }
        if (verification.status === 'not_persisted') {
          setDeleteWriteStatus('error');
          setDeleteWriteMessage(
            'La eliminación no se completó. Puede volver a intentarlo.'
          );
          pendingDeleteVerifyRef.current = null;
          return;
        }
        setDeleteWriteStatus('pending_confirmation');
        setDeleteWriteMessage(
          'Aún no se pudo confirmar el estado. Pulse «Verificar estado» antes de reintentar.'
        );
      } finally {
        setDeleteVerifying(false);
      }
    };

    try {
      let res: {
        success: boolean;
        error?: string;
        message?: string;
        timedOut?: boolean;
        ambiguousWrite?: boolean;
      };

      if (role === 'admin') {
        res = await deleteRecord(token || '', hoja, row, valoresOriginales);
      } else {
        if (!authKeySingleUse) {
          setDeleteWriteStatus('idle');
          setIdentityModal({
            open: true,
            operation: 'deleteRecord',
            record,
            valoresOriginales,
            itemSummary: buildDeleteLabel(record),
            submitting: false,
            error: 'Confirme su contraseña para eliminar el registro.',
          });
          return;
        }
        res = await deleteRecordWithAuth({
          token: token || '',
          authorizationKey: authKeySingleUse,
          hoja,
          row,
        });
      }

      if (res.success === true) {
        setDeleteWriteStatus('saved');
        await onReconcileDeletedRecord?.(hoja, row);
        // Obligatorio: resincronizar el módulo afectado para actualizar los numerosFila desplazados
        await syncModuleSafely(hoja);
        onSuccessToast('Registro eliminado correctamente.');
        setDeletingItem(null);
      } else if (isAmbiguousWriteResponse(res)) {
        setDeleteWriteStatus('pending_confirmation');
        setDeleteWriteMessage(
          'La respuesta tardó más de lo esperado. Verificando si el registro ya fue eliminado...'
        );
        pendingDeleteVerifyRef.current = runVerification;
        await runVerification();
      } else if (isSessionExpiredError(res.error || res.message)) {
        setDeletingItem(null);
        onSessionExpired();
      } else if (role !== 'admin' && isAuthKeyError(res.error || res.message)) {
        setDeleteWriteStatus('idle');
        setIdentityModal({
          open: true,
          operation: 'deleteRecord',
          record,
          valoresOriginales,
          itemSummary: buildDeleteLabel(record),
          submitting: false,
          error: translateAdminError(
            res.error || res.message,
            'La autorización venció. Confirme su identidad para eliminar el registro.'
          ),
        });
      } else if (isConcurrentChangeError(res.error || res.message)) {
        await syncModuleSafely(hoja);
        setDeletingItem(null);
        onErrorToast(
          'El registro cambió recientemente. Se actualizaron los datos; vuelva a seleccionarlo.'
        );
      } else {
        const msg = translateAdminError(
          res.error || res.message,
          'No se pudo eliminar el registro.'
        );
        setDeleteWriteStatus('error');
        setDeleteWriteMessage(msg);
        onErrorToast(msg);
      }
    } catch (err: unknown) {
      const msg = translateAdminError(
        err instanceof Error ? err.message : null,
        'Error al eliminar el registro.'
      );
      setDeleteWriteStatus('error');
      setDeleteWriteMessage(msg);
      onErrorToast(msg);
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (
      !deletingItem ||
      deleteSubmitting ||
      deleteVerifying ||
      deleteWriteStatus === 'pending_confirmation' ||
      identityModal.submitting
    ) {
      return;
    }
    if (!ensureOnlineAction()) return;

    if (role === 'admin') {
      await executeDeleteRequest(deletingItem.record, deletingItem.valoresOriginales);
      return;
    }

    // Usuario estándar: solicitar contraseña obligatoriamente en CADA eliminación
    setIdentityModal({
      open: true,
      operation: 'deleteRecord',
      record: deletingItem.record,
      valoresOriginales: deletingItem.valoresOriginales,
      itemSummary: deletingItem.label,
      submitting: false,
      error: null,
    });
  };

  const handleIdentityConfirm = async (password: string) => {
    const record = identityModal.record;
    if (!record || !token || identityModal.submitting) return;
    if (!ensureOnlineAction()) return;

    const originales =
      identityModal.valoresOriginales.length > 0
        ? identityModal.valoresOriginales
        : buildValoresOriginales(record);

    setIdentityModal((prev) => ({ ...prev, submitting: true, error: null }));

    const res = await authorizeRecord({
      token,
      password,
      operacion: identityModal.operation,
      hoja: record.hoja,
      row: record.row,
      valoresOriginales: originales,
    });

    if (res.success !== true || !res.authorizationKey) {
      if (isSessionExpiredError(res.error)) {
        setIdentityModal((prev) => ({ ...prev, open: false, submitting: false }));
        setEditingItem(null);
        setEditingValoresOriginales([]);
        setDeletingItem(null);
        onSessionExpired();
        return;
      }

      if (isConcurrentChangeError(res.error)) {
        setIdentityModal((prev) => ({ ...prev, open: false, submitting: false }));
        setEditingItem(null);
        setEditingValoresOriginales([]);
        setDeletingItem(null);
        await syncModuleSafely(record.hoja);
        onErrorToast(
          'El registro fue modificado recientemente. Se actualizaron los datos; vuelva a intentarlo.'
        );
        return;
      }

      setIdentityModal((prev) => ({
        ...prev,
        submitting: false,
        error: res.error || 'Contraseña incorrecta o autorización rechazada.',
      }));
      return;
    }

    const freshSingleUseKey = res.authorizationKey;
    const operation = identityModal.operation;
    const pendingValores = identityModal.pendingValores;

    // Consumir inmediatamente la authorizationKey sin almacenarla en estado ni caché
    setIdentityModal((prev) => ({
      ...prev,
      open: false,
      submitting: false,
      error: null,
      pendingValores: undefined,
    }));

    if (operation === 'updateRecord') {
      const valoresToSave = pendingValores || buildValoresForEditSave();
      if (valoresToSave) {
        await executeEditSaveRequest(record, originales, valoresToSave, freshSingleUseKey);
      }
    } else if (operation === 'deleteRecord') {
      await executeDeleteRequest(record, originales, freshSingleUseKey);
    }
  };

  // Report Export Helpers (Print / PDF / PNG / WhatsApp & Real Numeric Excel)
  const buildReportDocument = (): PrintableDocument => {
    const isAll = selectedOrigen === 'todos';
    const isBonif = selectedOrigen === 'Bonificaciones';
    const dateStr = formatDateES(getLocalTodayCalendarISO());

    if (isBonif) {
      return {
        format: 'a4',
        orientation: 'portrait',
        title: 'Reporte de Bonificaciones',
        subtitle: `Período: ${reportData.periodLabel}`,
        date: dateStr,
        summaryItems: [
          {
            label: 'Total Bonificaciones',
            value: formatBs(reportData.bonificacionesTotal),
            highlight: true,
          },
          {
            label: 'Registros',
            value: String(reportData.bonificacionesCount),
          },
        ],
        tables: [],
      };
    }

    if (isAll) {
      return {
        format: 'a4',
        orientation: 'landscape',
        title: 'Reporte por Categorías',
        subtitle: `Módulo: ${reportData.origenLabel} · Período: ${reportData.periodLabel}`,
        date: dateStr,
        tables: [
          {
            columns: [
              { label: 'Categoría', align: 'left' },
              { label: 'Retiro de inventario', align: 'right' },
              { label: 'Efectivo y Banco', align: 'right' },
              { label: 'Vencidos', align: 'right' },
              { label: 'Compra y Construcción', align: 'right' },
              { label: 'Total', align: 'right' },
            ],
            rows: reportData.rows.map((r) => [
              r.categoria,
              r.inventario > 0 ? formatBs(r.inventario) : '—',
              r.cajaBanco > 0 ? formatBs(r.cajaBanco) : '—',
              r.vencidos > 0 ? formatBs(r.vencidos) : '—',
              r.compraConstruccion > 0 ? formatBs(r.compraConstruccion) : '—',
              formatBs(r.total),
            ]),
            totalsRow: [
              'TOTAL GENERAL',
              formatBs(reportData.moduleTotals.inventario),
              formatBs(reportData.moduleTotals.cajaBanco),
              formatBs(reportData.moduleTotals.vencidos),
              formatBs(reportData.moduleTotals.compraConstruccion),
              formatBs(reportData.moduleTotals.total),
            ],
            emptyMessage: 'No existen categorías registradas en el período seleccionado.',
          },
        ],
        footerBox: {
          title: 'Bonificaciones (Separado)',
          subtitle: `${reportData.bonificacionesCount} ${
            reportData.bonificacionesCount === 1 ? 'registro' : 'registros'
          } sin categoría`,
          value: `+${formatBs(reportData.bonificacionesTotal)}`,
          tone: 'emerald',
        },
      };
    }

    return {
      format: 'a4',
      orientation: 'portrait',
      title: `Reporte — ${reportData.origenLabel}`,
      subtitle: `Período: ${reportData.periodLabel}`,
      date: dateStr,
      tables: [
        {
          columns: [
            { label: 'Categoría', align: 'left' },
            { label: 'Registros', align: 'right' },
            { label: 'Importe', align: 'right' },
          ],
          rows: reportData.rows.map((r) => [
            r.categoria,
            String(r.count),
            formatBs(r.total),
          ]),
          totalsRow: [
            `TOTAL ${reportData.origenLabel.toUpperCase()}`,
            String(reportData.moduleTotals.count),
            formatBs(reportData.moduleTotals.total),
          ],
          emptyMessage: 'No existen registros en el período seleccionado.',
        },
      ],
    };
  };

  const handlePrintReport = () => {
    setPrintDoc(buildReportDocument());
  };

  const handleExportReportExcel = () => {
    const slugPeriod = reportData.periodLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '_')
      .replace(/^_|_$/g, '');

    if (selectedOrigen === 'Bonificaciones') {
      exportToExcel(`reporte_bonificaciones_${slugPeriod}`, [
        {
          name: 'Bonificaciones',
          title: 'TIENDA IBNIAS — Reporte de Bonificaciones',
          subtitle: `Período: ${reportData.periodLabel}`,
          columns: [
            { header: 'Concepto', align: 'left', type: 'string' },
            { header: 'Registros', align: 'right', type: 'number' },
            { header: 'Total (Bs)', align: 'right', type: 'number' },
          ],
          rows: [
            ['Bonificaciones', reportData.bonificacionesCount, reportData.bonificacionesTotal],
          ],
          totalsRow: ['TOTAL', reportData.bonificacionesCount, reportData.bonificacionesTotal],
        },
      ]);
      return;
    }

    if (selectedOrigen === 'todos') {
      exportToExcel(`reporte_categorias_${slugPeriod}`, [
        {
          name: 'Por Categorías',
          title: 'TIENDA IBNIAS — Reporte por Categorías',
          subtitle: `Período: ${reportData.periodLabel}`,
          columns: [
            { header: 'Categoría', align: 'left', type: 'string' },
            { header: 'Retiro de inventario', align: 'right', type: 'number' },
            { header: 'Efectivo y Banco', align: 'right', type: 'number' },
            { header: 'Vencidos', align: 'right', type: 'number' },
            { header: 'Compra y Construcción', align: 'right', type: 'number' },
            { header: 'Total (Bs)', align: 'right', type: 'number' },
          ],
          rows: reportData.rows.map((r) => [
            r.categoria,
            r.inventario,
            r.cajaBanco,
            r.vencidos,
            r.compraConstruccion,
            r.total,
          ]),
          totalsRow: [
            'TOTAL GENERAL',
            reportData.moduleTotals.inventario,
            reportData.moduleTotals.cajaBanco,
            reportData.moduleTotals.vencidos,
            reportData.moduleTotals.compraConstruccion,
            reportData.moduleTotals.total,
          ],
        },
        {
          name: 'Bonificaciones',
          title: 'TIENDA IBNIAS — Bonificaciones (Separado)',
          subtitle: `Período: ${reportData.periodLabel}`,
          columns: [
            { header: 'Concepto', align: 'left', type: 'string' },
            { header: 'Registros', align: 'right', type: 'number' },
            { header: 'Total (Bs)', align: 'right', type: 'number' },
          ],
          rows: [
            [
              'Bonificaciones sin categoría',
              reportData.bonificacionesCount,
              reportData.bonificacionesTotal,
            ],
          ],
          totalsRow: [
            'TOTAL BONIFICACIONES',
            reportData.bonificacionesCount,
            reportData.bonificacionesTotal,
          ],
        },
      ]);
      return;
    }

    exportToExcel(`reporte_${selectedOrigen.toLowerCase().replace(/[^a-z0-9]+/gi, '_')}_${slugPeriod}`, [
      {
        name: reportData.origenLabel,
        title: `TIENDA IBNIAS — ${reportData.origenLabel}`,
        subtitle: `Período: ${reportData.periodLabel}`,
        columns: [
          { header: 'Categoría', align: 'left', type: 'string' },
          { header: 'Registros', align: 'right', type: 'number' },
          { header: 'Importe (Bs)', align: 'right', type: 'number' },
        ],
        rows: reportData.rows.map((r) => [r.categoria, r.count, r.total]),
        totalsRow: [
          'TOTAL',
          reportData.moduleTotals.count,
          reportData.moduleTotals.total,
        ],
      },
    ]);
  };

  // Active filter tracking
  const hasSecondaryFilters = periodo !== 'todo' || selectedDetalle !== 'todos';
  const hasAnyFilter = hasSecondaryFilters || selectedOrigen !== 'todos' || searchQuery.trim() !== '';

  const activeFilterSummaryParts: string[] = [];
  if (periodo === 'mes') {
    activeFilterSummaryParts.push(`${MONTH_NAMES_ES[selectedMonth - 1]} ${selectedYear}`);
  } else if (periodo === 'anio') {
    activeFilterSummaryParts.push(`Año ${selectedYear}`);
  }
  if (selectedDetalle !== 'todos') {
    activeFilterSummaryParts.push(selectedDetalle);
  }
  if (selectedOrigen !== 'todos') {
    activeFilterSummaryParts.push(getModuleMetaByOrigen(selectedOrigen).label);
  }

  const clearAllFilters = () => {
    setSelectedOrigen('todos');
    setPeriodo('todo');
    setSelectedDetalle('todos');
    setSearchQuery('');
  };

  const monthSelectOptions = useMemo(
    () => MONTH_NAMES_ES.map((m, idx) => ({ value: String(idx + 1), label: m })),
    []
  );
  const yearSelectOptions = useMemo(
    () => availableYears.map((y) => ({ value: String(y), label: String(y) })),
    [availableYears]
  );
  const periodoSelectOptions = useMemo(
    () => [
      { value: 'todo', label: 'Todo el historial' },
      { value: 'mes', label: 'Por mes' },
      { value: 'anio', label: 'Por año' },
    ],
    []
  );
  const detalleSelectOptions = useMemo(
    () => [
      { value: 'todos', label: `Todos los detalles (${availableDetalles.length})` },
      ...availableDetalles.map((d) => ({ value: d, label: d })),
    ],
    [availableDetalles]
  );
  const moduleSelectOptions = useMemo(
    () => [
      { value: 'todos', label: 'Todos los módulos' },
      ...GENERAL_MODULES_META.map((m) => ({ value: m.origen, label: m.label })),
    ],
    []
  );

  // Edit Modal dynamic live total
  const editPreviewTotal = useMemo(() => {
    if (!editingItem) return 0;
    if (editingItem.hoja === 'Retiro de inventario') {
      const c = parseInputNumber(editForm.cantidad);
      const p = parseInputNumber(editForm.precio);
      return (Number.isFinite(c) ? c : 0) * (Number.isFinite(p) ? p : 0);
    }
    if (editingItem.hoja === 'Vencidos') {
      const c = parseInputNumber(editForm.cantidad);
      const pc = parseInputNumber(editForm.precioCompra);
      const pv = parseInputNumber(editForm.precioVenta);
      return ((Number.isFinite(pc) ? pc : 0) - (Number.isFinite(pv) ? pv : 0)) * (Number.isFinite(c) ? c : 0);
    }
    if (editingItem.hoja === 'Bonificaciones') {
      const m = parseInputNumber(editForm.monto);
      return Number.isFinite(m) ? m : 0;
    }
    const p = parseInputNumber(editForm.precio);
    return Number.isFinite(p) ? p : 0;
  }, [editingItem, editForm]);

  const moduleTabs = [
    {
      id: 'todos' as const,
      label: ALL_ORIGEN_TAB_META.label,
      icon: ALL_ORIGEN_TAB_META.icon,
      iconContainerClass: ALL_ORIGEN_TAB_META.iconContainerClass,
    },
    ...GENERAL_MODULES_META.map((m) => ({
      id: m.origen,
      label: m.label,
      icon: m.icon,
      iconContainerClass: m.iconContainerClass,
    })),
  ];

  // ============================================================================
  // PANTALLA INDEPENDIENTE DE REPORTE EN MÓVIL
  // ============================================================================
  if (showReportView && !isDesktop) {
    const mobileModuleSummaries = [
      {
        meta: GENERAL_MODULES_META[0],
        value: reportData.moduleTotals.inventario,
      },
      {
        meta: GENERAL_MODULES_META[1],
        value: reportData.moduleTotals.cajaBanco,
      },
      {
        meta: GENERAL_MODULES_META[2],
        value: reportData.moduleTotals.vencidos,
      },
      {
        meta: GENERAL_MODULES_META[3],
        value: reportData.moduleTotals.compraConstruccion,
      },
    ];

    return (
      <>
        <div className="max-w-3xl mx-auto px-3.5 py-3 space-y-3.5">
          {/* Encabezado independiente */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setShowReportView(false)}
                className="h-10 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Volver</span>
              </button>
              <div className="min-w-0">
                <h1 className="text-base font-bold text-slate-900 truncate">
                  Reporte por categorías
                </h1>
                <p className="text-[11px] text-slate-500 truncate">
                  {reportData.origenLabel} · {reportData.periodLabel}
                </p>
              </div>
            </div>
          </div>

          {/* Barra de acciones */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowMobileReportFilters((v) => !v)}
              className={`flex-1 h-10 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                showMobileReportFilters || hasSecondaryFilters
                  ? 'border-[#F7B6B6] bg-[#FFF2F2] text-[#B80201]'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Filtros</span>
            </button>

            <AdminShareMenuButton
              getDocument={buildReportDocument}
              onPrint={handlePrintReport}
              onExportExcel={handleExportReportExcel}
              ariaLabel="Imprimir, exportar o compartir reporte"
            />
          </div>

          {/* Filtros plegables en reporte móvil */}
          {showMobileReportFilters && (
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Módulo
                </label>
                <CustomSelect
                  value={selectedOrigen}
                  onChange={(val) => {
                    setSelectedOrigen(val as 'todos' | RegistroOrigen);
                    setSelectedDetalle('todos');
                  }}
                  options={moduleSelectOptions}
                  size="sm"
                  ariaLabel="Módulo"
                  sheetTitle="Seleccionar módulo"
                />
              </div>
              <div className="grid grid-cols-1 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Período
                  </label>
                  <CustomSelect
                    value={periodo}
                    onChange={(val) => setPeriodo(val as 'todo' | 'mes' | 'anio')}
                    options={periodoSelectOptions}
                    size="sm"
                    ariaLabel="Período"
                    sheetTitle="Seleccionar período"
                  />
                </div>
                {periodo !== 'todo' && (
                  <div className={periodo === 'mes' ? 'grid grid-cols-2 gap-2' : ''}>
                    {periodo === 'mes' && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Mes
                        </label>
                        <CustomSelect
                          value={String(selectedMonth)}
                          onChange={(val) => setSelectedMonth(Number(val))}
                          options={monthSelectOptions}
                          size="sm"
                          ariaLabel="Mes"
                          sheetTitle="Seleccionar mes"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Año
                      </label>
                      <CustomSelect
                        value={String(selectedYear)}
                        onChange={(val) => setSelectedYear(Number(val))}
                        options={yearSelectOptions}
                        size="sm"
                        ariaLabel="Año"
                        sheetTitle="Seleccionar año"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Resumen por módulo */}
          {selectedOrigen !== 'Bonificaciones' && (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 space-y-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Resumen por módulo
              </h2>
              <div className="divide-y divide-slate-100">
                {mobileModuleSummaries
                  .filter((item) => selectedOrigen === 'todos' || item.meta.origen === selectedOrigen)
                  .map(({ meta, value }) => {
                    const Icon = meta.icon;
                    return (
                      <div
                        key={meta.origen}
                        className="py-2 flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 ${meta.iconContainerClass}`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </div>
                          <span className="text-xs font-semibold text-slate-800 truncate">
                            {meta.label}
                          </span>
                        </div>
                        <span className="text-xs font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatBs(value)}
                        </span>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Acordeones colapsables por categoría (colapsados inicialmente) */}
          {selectedOrigen !== 'Bonificaciones' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Categorías ({reportData.rows.length})
                </h2>
              </div>

              {reportData.rows.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-xs text-slate-500">
                  No existen registros para este período.
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200/90 divide-y divide-slate-100 overflow-hidden">
                  {reportData.rows.map((row) => {
                    const isExpanded = expandedReportCategories.has(row.categoria);
                    return (
                      <div key={row.categoria}>
                        <button
                          type="button"
                          onClick={() => toggleReportCategory(row.categoria)}
                          className="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left hover:bg-slate-50 transition cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                            )}
                            <span className="text-xs font-bold text-slate-900 truncate">
                              {row.categoria}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                              ({row.count})
                            </span>
                          </div>
                          <span className="text-xs font-bold text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                            {formatBs(row.total)}
                          </span>
                        </button>

                        {isExpanded && (
                          <div className="px-3.5 pb-3 pt-1 bg-slate-50/70 border-t border-slate-100 grid grid-cols-2 gap-2 text-[11px]">
                            <div className="flex items-center justify-between gap-2 bg-white rounded-lg px-2.5 py-1.5 border border-slate-200/70">
                              <span className="text-slate-600 truncate">Retiro inv.</span>
                              <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                {row.inventario > 0 ? formatBs(row.inventario) : '—'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 bg-white rounded-lg px-2.5 py-1.5 border border-slate-200/70">
                              <span className="text-slate-600 truncate">Efectivo y Banco</span>
                              <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                {row.cajaBanco > 0 ? formatBs(row.cajaBanco) : '—'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 bg-white rounded-lg px-2.5 py-1.5 border border-slate-200/70">
                              <span className="text-slate-600 truncate">Vencidos</span>
                              <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                {row.vencidos > 0 ? formatBs(row.vencidos) : '—'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 bg-white rounded-lg px-2.5 py-1.5 border border-slate-200/70">
                              <span className="text-slate-600 truncate">Compra y Const.</span>
                              <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                {row.compraConstruccion > 0
                                  ? formatBs(row.compraConstruccion)
                                  : '—'}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Total final */}
              <div className="bg-slate-900 text-white rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-xs font-bold uppercase tracking-wider">
                  {selectedOrigen === 'todos'
                    ? 'Total General'
                    : `Total ${reportData.origenLabel}`}
                </span>
                <span className="text-base font-bold tabular-nums whitespace-nowrap">
                  {formatBs(reportData.moduleTotals.total)}
                </span>
              </div>
            </div>
          )}

          {/* Tarjeta separada de Bonificaciones */}
          {(selectedOrigen === 'todos' || selectedOrigen === 'Bonificaciones') && (
            <div className="rounded-2xl bg-[#EAF5EE] border border-[#CFE8D7] px-4 py-3.5 flex items-center justify-between gap-3 text-[#1B5E39]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-xl bg-white/80 border border-[#A8D5BB] flex items-center justify-center shrink-0">
                  <Gift className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">Bonificaciones (Separado)</p>
                  <p className="text-[11px] opacity-85 truncate">
                    {reportData.bonificacionesCount}{' '}
                    {reportData.bonificacionesCount === 1 ? 'registro' : 'registros'} sin categoría
                  </p>
                </div>
              </div>
              <span className="text-sm font-bold tabular-nums whitespace-nowrap shrink-0">
                +{formatBs(reportData.bonificacionesTotal)}
              </span>
            </div>
          )}
        </div>

        <PrintDocumentModal document={printDoc} onClose={() => setPrintDoc(null)} />
      </>
    );
  }

  // ============================================================================
  // PANTALLA PRINCIPAL DE REGISTROS
  // ============================================================================
  return (
    <div className="max-w-5xl mx-auto pb-6">
      {/* CABECERA PEGAJOSA (STICKY OPACA) */}
      <div className="sticky top-14 md:top-0 z-20 bg-slate-100 border-b border-slate-200 px-3 sm:px-5 py-2.5 space-y-2">
        {/* Fila 1: Título y acciones principales */}
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight truncate">
            Registros
          </h1>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowReportView(true);
                if (!isDesktop && typeof window !== 'undefined') {
                  window.scrollTo({ top: 0, behavior: 'auto' });
                }
              }}
              className="h-9 px-3 rounded-xl border border-violet-200 bg-violet-50 hover:bg-violet-100 text-violet-700 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
              title="Ver reporte agrupado por categorías y módulos"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Reporte</span>
            </button>

            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={refreshing}
              className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
              title="Actualizar registros"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-slate-600 ${refreshing ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
          </div>
        </div>

        {/* Fila 2: Buscador + Botón Filtros */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por producto, detalle o fecha..."
              className="w-full h-9 rounded-xl border border-slate-200 bg-white pl-9 pr-8 text-xs sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 h-6 w-6 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                aria-label="Limpiar búsqueda"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowFiltersModal(true)}
            className={`h-9 px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 shrink-0 transition cursor-pointer ${
              hasSecondaryFilters
                ? 'border-blue-300 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            <span>Filtros</span>
            {hasSecondaryFilters && (
              <span className="h-1.5 w-1.5 rounded-full bg-blue-600 inline-block" />
            )}
          </button>
        </div>

        {/* Fila 3: Conteo y resumen de filtros activos */}
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 min-h-[20px]">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <span className="font-semibold text-slate-600 tabular-nums">
              {filteredRecords.length === records.length
                ? `${filteredRecords.length} registros`
                : `${filteredRecords.length} de ${records.length} registros`}
            </span>
            {refreshing && records.length > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600">
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>Actualizando...</span>
              </span>
            )}
            {activeFilterSummaryParts.length > 0 && (
              <span className="text-slate-400 truncate">
                · {activeFilterSummaryParts.join(' · ')}
              </span>
            )}
          </div>

          {hasAnyFilter && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="text-blue-600 hover:text-blue-700 font-semibold shrink-0 cursor-pointer"
            >
              Limpiar
            </button>
          )}
        </div>
      </div>

      {/* CONTENIDO DESPLAZABLE */}
      <div className="px-3 sm:px-5 pt-3 space-y-3">
        {/* 6 BOTONES DE MÓDULO (2 cols x 3 filas en móvil sin scroll horizontal, 1 fila en desktop) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {moduleTabs.map((tab) => {
            const Icon = tab.icon;
            const isSelected = selectedOrigen === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSelectedOrigen(tab.id);
                  setSelectedDetalle('todos');
                }}
                className={`min-h-[42px] px-2.5 py-2 rounded-xl border text-left flex items-center gap-2 transition cursor-pointer touch-manipulation ${
                  isSelected
                    ? 'bg-white border-blue-500 text-blue-700 ring-1 ring-blue-500/20 shadow-2xs font-semibold'
                    : 'bg-white/90 border-slate-200/90 text-slate-700 hover:bg-white font-medium'
                }`}
              >
                <span
                  className={`h-6 w-6 rounded-lg flex items-center justify-center shrink-0 ${tab.iconContainerClass}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="text-[11px] sm:text-xs leading-tight truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* LISTADO DE REGISTROS */}
        {initialLoading && records.length === 0 ? (
          <div className="py-12 text-center bg-white rounded-2xl border border-slate-200/90">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600 mx-auto" />
            <p className="mt-2 text-xs font-medium text-slate-500">Cargando registros...</p>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="py-12 text-center bg-white rounded-2xl border border-slate-200/90 px-4">
            <FileSpreadsheet className="h-8 w-8 text-slate-300 mx-auto" />
            <h4 className="mt-2 text-sm font-semibold text-slate-700">
              No hay registros para este filtro
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              Ajuste la búsqueda, el módulo o los filtros activos.
            </p>
          </div>
        ) : (
          <div
            ref={listContainerRef}
            className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-x-clip"
          >
            {/* VISTA MÓVIL: Filas compactas de 3 líneas */}
            {!isDesktop ? (
              <div className="divide-y divide-slate-100">
                {topSpacerPx > 0 && <div style={{ height: `${topSpacerPx}px` }} aria-hidden="true" />}

                {visibleRecords.map((item) => {
                  const meta = getModuleMetaByOrigen(item.origen);
                  const ModIcon = meta.icon;
                  const isBonif = item.origen === 'Bonificaciones';
                  const subParts: string[] = [];
                  if (item.detalle && !isBonif) subParts.push(item.detalle);
                  if (item.cantidad !== undefined && item.cantidad > 0) {
                    subParts.push(`Cant: ${item.cantidad}`);
                  }
                  if (item.precio !== undefined && item.precio > 0) {
                    subParts.push(`P.U: ${formatBs(item.precio)}`);
                  }
                  if (item.precioCompra !== undefined && item.precioCompra > 0) {
                    subParts.push(
                      `Compra: ${formatBs(item.precioCompra)}${
                        item.precioVenta ? ` · Venta: ${formatBs(item.precioVenta)}` : ''
                      }`
                    );
                  }

                  return (
                    <div key={item.id} className="px-3 py-2.5 space-y-1">
                      {/* Línea 1: Fecha + Módulo */}
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-medium text-slate-500 tabular-nums shrink-0">
                          {formatDateES(item.fecha)}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold truncate ${meta.badgeClass}`}
                        >
                          <ModIcon className="h-3 w-3 shrink-0" />
                          <span className="truncate">{meta.label}</span>
                        </span>
                      </div>

                      {/* Línea 2: Concepto + Importe */}
                      <div className="flex items-baseline justify-between gap-2.5">
                        <span className="text-xs font-semibold text-slate-900 truncate min-w-0">
                          {item.producto || item.detalle || 'Sin descripción'}
                        </span>
                        <span
                          className={`text-xs font-bold tabular-nums whitespace-nowrap shrink-0 ${
                            isBonif ? 'text-[#28734D]' : 'text-slate-900'
                          }`}
                        >
                          {isBonif ? `+${formatBs(item.monto)}` : formatBs(item.monto)}
                        </span>
                      </div>

                      {/* Línea 3: Subdetalle + Editar / Eliminar */}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-[11px] text-slate-500 truncate min-w-0">
                          {subParts.length > 0 ? subParts.join(' · ') : isBonif ? 'Sin categoría' : '—'}
                        </span>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleStartEdit(item)}
                            disabled={syncingMutationModule === meta.syncModule}
                            className="h-7 w-7 rounded-lg border border-blue-200/80 bg-blue-50/90 hover:bg-blue-100 text-blue-700 flex items-center justify-center transition cursor-pointer disabled:opacity-45"
                            title="Editar registro"
                            aria-label="Editar registro"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStartDelete(item)}
                            disabled={syncingMutationModule === meta.syncModule}
                            className="h-7 w-7 rounded-lg border border-rose-200/80 bg-rose-50/90 hover:bg-rose-100 text-rose-700 flex items-center justify-center transition cursor-pointer disabled:opacity-45"
                            title="Eliminar registro"
                            aria-label="Eliminar registro"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {bottomSpacerPx > 0 && (
                  <div style={{ height: `${bottomSpacerPx}px` }} aria-hidden="true" />
                )}
              </div>
            ) : (
              /* VISTA DESKTOP: Tabla limpia con encabezado fijo opaco y padding seguro para acciones */
              <table className="w-full text-left border-separate border-spacing-0 text-xs">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <th className="sticky top-[134px] md:top-[122px] z-10 bg-slate-100 border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] first:rounded-tl-2xl py-2.5 px-3 whitespace-nowrap">Fecha</th>
                    <th className="sticky top-[134px] md:top-[122px] z-10 bg-slate-100 border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2.5 px-3 whitespace-nowrap">Módulo</th>
                    <th className="sticky top-[134px] md:top-[122px] z-10 bg-slate-100 border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2.5 px-3">Concepto</th>
                    <th className="sticky top-[134px] md:top-[122px] z-10 bg-slate-100 border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2.5 px-3">Detalle</th>
                    <th className="sticky top-[134px] md:top-[122px] z-10 bg-slate-100 border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2.5 px-3 text-right whitespace-nowrap">Importe</th>
                    <th className="sticky top-[134px] md:top-[122px] z-10 bg-slate-100 border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] last:rounded-tr-2xl py-2.5 pl-3 pr-4 text-right whitespace-nowrap">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {topSpacerPx > 0 && (
                    <tr aria-hidden="true">
                      <td colSpan={6} style={{ height: `${topSpacerPx}px`, padding: 0 }} />
                    </tr>
                  )}

                  {visibleRecords.map((item) => {
                    const meta = getModuleMetaByOrigen(item.origen);
                    const ModIcon = meta.icon;
                    const isBonif = item.origen === 'Bonificaciones';
                    const subParts: string[] = [];
                    if (item.detalle && !isBonif) subParts.push(item.detalle);
                    if (item.cantidad !== undefined && item.cantidad > 0) {
                      subParts.push(`Cant: ${item.cantidad}`);
                    }
                    if (item.precio !== undefined && item.precio > 0) {
                      subParts.push(`P.U: ${formatBs(item.precio)}`);
                    }
                    if (item.precioCompra !== undefined && item.precioCompra > 0) {
                      subParts.push(
                        `Compra: ${formatBs(item.precioCompra)}${
                          item.precioVenta ? ` · Venta: ${formatBs(item.precioVenta)}` : ''
                        }`
                      );
                    }

                    return (
                      <tr key={item.id} className="hover:bg-slate-50/85 transition">
                        <td className="py-2.5 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                          {formatDateES(item.fecha)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[11px] font-semibold ${meta.badgeClass}`}
                          >
                            <ModIcon className="h-3.5 w-3.5 shrink-0" />
                            <span>{meta.label}</span>
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900 max-w-[260px] truncate">
                          {item.producto || item.detalle || 'Sin descripción'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-500 max-w-[240px] truncate">
                          {subParts.length > 0 ? subParts.join(' · ') : isBonif ? 'Sin categoría' : '—'}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-bold tabular-nums whitespace-nowrap ${
                            isBonif ? 'text-[#28734D]' : 'text-slate-900'
                          }`}
                        >
                          {isBonif ? `+${formatBs(item.monto)}` : formatBs(item.monto)}
                        </td>
                        <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleStartEdit(item)}
                              disabled={syncingMutationModule === meta.syncModule}
                              className="h-8 w-8 rounded-lg border border-blue-200/80 bg-blue-50/90 hover:bg-blue-100 text-blue-700 inline-flex items-center justify-center transition cursor-pointer disabled:opacity-45"
                              title="Editar registro"
                              aria-label="Editar registro"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartDelete(item)}
                              disabled={syncingMutationModule === meta.syncModule}
                              className="h-8 w-8 rounded-lg border border-rose-200/80 bg-rose-50/90 hover:bg-rose-100 text-rose-700 inline-flex items-center justify-center transition cursor-pointer disabled:opacity-45"
                              title="Eliminar registro"
                              aria-label="Eliminar registro"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {bottomSpacerPx > 0 && (
                    <tr aria-hidden="true">
                      <td colSpan={6} style={{ height: `${bottomSpacerPx}px`, padding: 0 }} />
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {/* MODAL DE FILTROS */}
      {showFiltersModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/55 backdrop-blur-xs"
          onClick={() => setShowFiltersModal(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-blue-600" />
                <span>Filtros</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowFiltersModal(false)}
                className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                aria-label="Cerrar filtros"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  <span>Período</span>
                </label>
                <CustomSelect
                  value={periodo}
                  onChange={(val) => setPeriodo(val as 'todo' | 'mes' | 'anio')}
                  options={periodoSelectOptions}
                  size="md"
                  ariaLabel="Período"
                  sheetTitle="Seleccionar período"
                />
              </div>

              {periodo !== 'todo' && (
                <div className={periodo === 'mes' ? 'grid grid-cols-2 gap-2.5' : ''}>
                  {periodo === 'mes' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Mes
                      </label>
                      <CustomSelect
                        value={String(selectedMonth)}
                        onChange={(val) => setSelectedMonth(Number(val))}
                        options={monthSelectOptions}
                        size="md"
                        ariaLabel="Mes"
                        sheetTitle="Seleccionar mes"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Año
                    </label>
                    <CustomSelect
                      value={String(selectedYear)}
                      onChange={(val) => setSelectedYear(Number(val))}
                      options={yearSelectOptions}
                      size="md"
                      ariaLabel="Año"
                      sheetTitle="Seleccionar año"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Detalle / Categoría
                </label>
                <CustomSelect
                  value={selectedOrigen === 'Bonificaciones' ? 'todos' : selectedDetalle}
                  onChange={setSelectedDetalle}
                  options={
                    selectedOrigen === 'Bonificaciones'
                      ? [{ value: 'todos', label: 'Sin categorías (Bonificaciones)' }]
                      : detalleSelectOptions
                  }
                  disabled={selectedOrigen === 'Bonificaciones'}
                  size="md"
                  ariaLabel="Detalle o categoría"
                  sheetTitle="Seleccionar detalle"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2 pb-safe">
              <button
                type="button"
                onClick={() => {
                  setPeriodo('todo');
                  setSelectedDetalle('todos');
                }}
                className="h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition cursor-pointer"
              >
                Restablecer
              </button>
              <button
                type="button"
                onClick={() => setShowFiltersModal(false)}
                className="h-11 rounded-xl bg-[#D20201] hover:bg-[#B80201] active:bg-[#9E0101] text-white text-sm font-semibold transition cursor-pointer"
              >
                Aplicar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE EDICIÓN */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                    getModuleMetaByHoja(editingItem.hoja).iconContainerClass
                  }`}
                >
                  <Edit3 className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 truncate">
                    Editar registro
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    {getModuleMetaByHoja(editingItem.hoja).label}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingItem(null);
                  setEditingValoresOriginales([]);
                }}
                disabled={editSubmitting || identityModal.submitting}
                className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                aria-label="Cerrar edición"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Fecha
                </label>
                <input
                  type="date"
                  value={editForm.fecha}
                  onChange={(e) => setEditForm({ ...editForm, fecha: e.target.value })}
                  required
                  className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/90 px-3 text-sm font-medium text-slate-900 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                />
              </div>

              {editingItem.origen === 'Bonificaciones' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Descripción
                  </label>
                  <input
                    type="text"
                    value={editForm.producto}
                    onChange={(e) => setEditForm({ ...editForm, producto: e.target.value })}
                    required
                    className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/90 px-3 text-sm font-medium text-slate-900 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {editingItem.hoja === 'Retiro de inventario'
                        ? 'Producto retirado'
                        : 'Producto / Concepto'}
                    </label>
                    <input
                      type="text"
                      value={editForm.producto}
                      onChange={(e) => setEditForm({ ...editForm, producto: e.target.value })}
                      required
                      className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/90 px-3 text-sm font-medium text-slate-900 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                    />
                  </div>

                  {(() => {
                    const baseOptions = getCategoryOptionsForHoja(editingItem.hoja);
                    if (baseOptions.length === 0) return null;
                    const selectOptions =
                      editForm.detalle && !baseOptions.includes(editForm.detalle)
                        ? [editForm.detalle, ...baseOptions]
                        : baseOptions;
                    return (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Detalle
                        </label>
                        <CustomSelect
                          value={editForm.detalle}
                          onChange={(val) => setEditForm({ ...editForm, detalle: val })}
                          options={selectOptions}
                          size="md"
                          ariaLabel="Detalle"
                          sheetTitle="Seleccionar detalle"
                        />
                      </div>
                    );
                  })()}
                </>
              )}

              {editingItem.hoja === 'Retiro de inventario' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Cantidad retirada
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={editForm.cantidad}
                      onChange={(e) =>
                        setEditForm({ ...editForm, cantidad: sanitizeEditTypingNumeric(e.target.value) })
                      }
                      onPaste={(e) =>
                        handleEditNumericPaste(e, (val) =>
                          setEditForm((prev) => ({ ...prev, cantidad: val }))
                        )
                      }
                      required
                      className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/90 px-3 text-sm font-medium text-slate-900 tabular-nums focus:bg-white focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Precio unitario (Bs)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={editForm.precio}
                      onChange={(e) =>
                        setEditForm({ ...editForm, precio: sanitizeEditTypingNumeric(e.target.value) })
                      }
                      onPaste={(e) =>
                        handleEditNumericPaste(e, (val) =>
                          setEditForm((prev) => ({ ...prev, precio: val }))
                        )
                      }
                      required
                      className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/90 px-3 text-sm font-semibold text-slate-900 tabular-nums focus:bg-white focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {editingItem.hoja === 'Vencidos' && (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Cantidad
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={editForm.cantidad}
                      onChange={(e) =>
                        setEditForm({ ...editForm, cantidad: sanitizeEditTypingNumeric(e.target.value) })
                      }
                      onPaste={(e) =>
                        handleEditNumericPaste(e, (val) =>
                          setEditForm((prev) => ({ ...prev, cantidad: val }))
                        )
                      }
                      required
                      className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/90 px-2.5 text-sm font-medium text-slate-900 tabular-nums focus:bg-white focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      P. Compra
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={editForm.precioCompra}
                      onChange={(e) =>
                        setEditForm({
                          ...editForm,
                          precioCompra: sanitizeEditTypingNumeric(e.target.value),
                        })
                      }
                      onPaste={(e) =>
                        handleEditNumericPaste(e, (val) =>
                          setEditForm((prev) => ({ ...prev, precioCompra: val }))
                        )
                      }
                      required
                      className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/90 px-2.5 text-sm font-medium text-slate-900 tabular-nums focus:bg-white focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      P. Venta
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={editForm.precioVenta}
                      onChange={(e) =>
                        setEditForm({
                          ...editForm,
                          precioVenta: sanitizeEditTypingNumeric(e.target.value),
                        })
                      }
                      onPaste={(e) =>
                        handleEditNumericPaste(e, (val) =>
                          setEditForm((prev) => ({ ...prev, precioVenta: val }))
                        )
                      }
                      className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/90 px-2.5 text-sm font-medium text-slate-900 tabular-nums focus:bg-white focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {(editingItem.hoja === 'Gastos de Caja y Banco' ||
                editingItem.hoja === 'Compra bienes y Construccion') && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Monto (Bs)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={editForm.precio}
                    onChange={(e) =>
                      setEditForm({ ...editForm, precio: sanitizeEditTypingNumeric(e.target.value) })
                    }
                    onPaste={(e) =>
                      handleEditNumericPaste(e, (val) =>
                        setEditForm((prev) => ({ ...prev, precio: val }))
                      )
                    }
                    required
                    className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/90 px-3 text-sm font-semibold text-slate-900 tabular-nums focus:bg-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
              )}

              {editingItem.hoja === 'Bonificaciones' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Monto (Bs)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={editForm.monto}
                    onChange={(e) =>
                      setEditForm({ ...editForm, monto: sanitizeEditTypingNumeric(e.target.value) })
                    }
                    onPaste={(e) =>
                      handleEditNumericPaste(e, (val) =>
                        setEditForm((prev) => ({ ...prev, monto: val }))
                      )
                    }
                    required
                    className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/90 px-3 text-sm font-semibold text-slate-900 tabular-nums focus:bg-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
              )}

              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-600">Total calculado</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatBs(editPreviewTotal)}
                </span>
              </div>

              {editWriteStatus !== 'idle' && editWriteStatus !== 'saved' && (
                <WriteStatusNotice
                  status={editWriteStatus}
                  message={editWriteMessage}
                  verifying={editVerifying}
                  onVerify={
                    pendingEditVerifyRef.current
                      ? () => void pendingEditVerifyRef.current?.()
                      : undefined
                  }
                />
              )}

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setEditingItem(null);
                    setEditingValoresOriginales([]);
                    setEditWriteStatus('idle');
                    setEditWriteMessage(null);
                    pendingEditVerifyRef.current = null;
                  }}
                  disabled={editSubmitting || editVerifying || identityModal.submitting}
                  className="h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 cursor-pointer disabled:opacity-55"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={
                    editSubmitting ||
                    editVerifying ||
                    editWriteStatus === 'pending_confirmation' ||
                    identityModal.submitting
                  }
                  className="h-10 rounded-xl bg-[#D20201] hover:bg-[#B80201] active:bg-[#9E0101] text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {editSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Guardando...</span>
                    </>
                  ) : (
                    <span>Guardar cambios</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE ELIMINACIÓN */}
      {deletingItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reports-delete-title"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl border border-slate-200 relative text-center space-y-4">
            <button
              type="button"
              onClick={() => {
                setDeletingItem(null);
                setDeleteWriteStatus('idle');
                setDeleteWriteMessage(null);
                pendingDeleteVerifyRef.current = null;
              }}
              disabled={deleteSubmitting || deleteVerifying || identityModal.submitting}
              className="absolute right-4 top-4 h-8 w-8 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer disabled:opacity-50"
              aria-label="Cerrar"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="h-12 w-12 rounded-full bg-rose-50 border border-rose-200 text-[#D20201] flex items-center justify-center mx-auto">
              <AlertTriangle className="h-6 w-6" />
            </div>

            <div className="space-y-1.5">
              <h3 id="reports-delete-title" className="text-base font-bold text-slate-900">
                ¿Eliminar este registro?
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Esta acción eliminará el movimiento seleccionado de forma permanente.
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs font-semibold text-slate-800 text-left">
              {deletingItem.label}
            </div>

            {deleteWriteStatus !== 'idle' && deleteWriteStatus !== 'saved' && (
              <div className="text-left">
                <WriteStatusNotice
                  status={deleteWriteStatus}
                  message={deleteWriteMessage}
                  verifying={deleteVerifying}
                  onVerify={
                    pendingDeleteVerifyRef.current
                      ? () => void pendingDeleteVerifyRef.current?.()
                      : undefined
                  }
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setDeletingItem(null);
                  setDeleteWriteStatus('idle');
                  setDeleteWriteMessage(null);
                  pendingDeleteVerifyRef.current = null;
                }}
                disabled={deleteSubmitting || deleteVerifying || identityModal.submitting}
                className="h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 cursor-pointer disabled:opacity-55"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={
                  deleteSubmitting ||
                  deleteVerifying ||
                  deleteWriteStatus === 'pending_confirmation' ||
                  identityModal.submitting
                }
                className="h-11 rounded-xl bg-[#D20201] hover:bg-[#B80201] text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 shadow-sm"
              >
                {deleteSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Eliminando...</span>
                  </>
                ) : (
                  <span>Eliminar</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CONFIRMAR IDENTIDAD (PARA USUARIO ESTÁNDAR) */}
      <IdentityConfirmModal
        open={identityModal.open}
        operation={identityModal.operation}
        itemSummary={identityModal.itemSummary}
        submitting={identityModal.submitting}
        error={identityModal.error}
        onConfirm={handleIdentityConfirm}
        onCancel={() =>
          setIdentityModal((prev) => ({
            ...prev,
            open: false,
            submitting: false,
            error: null,
            pendingValores: undefined,
          }))
        }
      />

      {/* MODAL DE REPORTE EN COMPUTADORA */}
      {showReportView && isDesktop && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          onClick={() => setShowReportView(false)}
        >
          <div
            className={`w-full ${
              selectedOrigen === 'todos' ? 'max-w-4xl' : 'max-w-xl'
            } max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera del reporte */}
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/80 space-y-3 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-violet-700" />
                    <span>
                      {selectedOrigen === 'Bonificaciones'
                        ? 'Reporte de Bonificaciones'
                        : 'Reporte por Categorías'}
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {reportData.origenLabel} · {reportData.periodLabel}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <AdminShareMenuButton
                    getDocument={buildReportDocument}
                    onPrint={handlePrintReport}
                    onExportExcel={handleExportReportExcel}
                    ariaLabel="Imprimir, exportar o compartir reporte"
                  />
                  <button
                    type="button"
                    onClick={() => setShowReportView(false)}
                    className="h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 flex items-center justify-center cursor-pointer"
                    aria-label="Cerrar reporte"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Selectores rápidos de módulo y período */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <CustomSelect
                  value={selectedOrigen}
                  onChange={(val) => {
                    setSelectedOrigen(val as 'todos' | RegistroOrigen);
                    setSelectedDetalle('todos');
                  }}
                  options={moduleSelectOptions}
                  size="sm"
                  ariaLabel="Módulo"
                />
                <CustomSelect
                  value={periodo}
                  onChange={(val) => setPeriodo(val as 'todo' | 'mes' | 'anio')}
                  options={periodoSelectOptions}
                  size="sm"
                  ariaLabel="Período"
                />
                {periodo === 'mes' && (
                  <CustomSelect
                    value={String(selectedMonth)}
                    onChange={(val) => setSelectedMonth(Number(val))}
                    options={monthSelectOptions}
                    size="sm"
                    ariaLabel="Mes"
                  />
                )}
                {periodo !== 'todo' && (
                  <CustomSelect
                    value={String(selectedYear)}
                    onChange={(val) => setSelectedYear(Number(val))}
                    options={yearSelectOptions}
                    size="sm"
                    ariaLabel="Año"
                  />
                )}
              </div>
            </div>

            {/* Cuerpo del reporte */}
            <div className="p-5 overflow-y-auto space-y-4">
              {selectedOrigen === 'Bonificaciones' ? (
                <div className="rounded-2xl bg-[#EAF5EE] border border-[#CFE8D7] p-5 flex items-center justify-between gap-4 text-[#1B5E39]">
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-xl bg-white/85 border border-[#A8D5BB] flex items-center justify-center shrink-0">
                      <Gift className="h-5 w-5" />
                    </div>
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wider block">
                        Total Bonificaciones
                      </span>
                      <p className="text-xs opacity-85 mt-0.5">
                        {reportData.bonificacionesCount}{' '}
                        {reportData.bonificacionesCount === 1 ? 'registro' : 'registros'} en{' '}
                        {reportData.periodLabel.toLowerCase()}
                      </p>
                    </div>
                  </div>
                  <div className="text-2xl font-bold tabular-nums whitespace-nowrap">
                    +{formatBs(reportData.bonificacionesTotal)}
                  </div>
                </div>
              ) : reportData.rows.length === 0 && reportData.bonificacionesCount === 0 ? (
                <div className="py-10 text-center bg-slate-50 rounded-2xl border border-slate-200 px-4">
                  <FileSpreadsheet className="h-8 w-8 text-slate-300 mx-auto" />
                  <h4 className="mt-2 text-sm font-semibold text-slate-700">
                    Sin datos para este reporte
                  </h4>
                  <p className="text-xs text-slate-400 mt-0.5">
                    No existen registros para el módulo y período seleccionados.
                  </p>
                </div>
              ) : selectedOrigen === 'todos' ? (
                <>
                  {reportData.rows.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-separate border-spacing-0 text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                              <th className="py-2.5 px-3">Categoría</th>
                              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                Retiro de inventario
                              </th>
                              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                Efectivo y Banco
                              </th>
                              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                Vencidos
                              </th>
                              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                Compra y Construcción
                              </th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap text-slate-800">
                                Total
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {reportData.rows.map((row) => (
                              <tr key={row.categoria} className="hover:bg-slate-50/80 transition">
                                <td className="py-2 px-3 font-semibold text-slate-800">
                                  {row.categoria}
                                </td>
                                <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                                  {row.inventario > 0 ? formatBs(row.inventario) : '—'}
                                </td>
                                <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                                  {row.cajaBanco > 0 ? formatBs(row.cajaBanco) : '—'}
                                </td>
                                <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                                  {row.vencidos > 0 ? formatBs(row.vencidos) : '—'}
                                </td>
                                <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                                  {row.compraConstruccion > 0
                                    ? formatBs(row.compraConstruccion)
                                    : '—'}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums font-bold whitespace-nowrap text-slate-900 bg-slate-50/60">
                                  {formatBs(row.total)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr className="bg-slate-900 text-white tabular-nums text-xs font-bold border-t border-slate-300">
                              <td className="py-2.5 px-3 uppercase text-[11px] tracking-wider">
                                Total General
                              </td>
                              <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                {formatBs(reportData.moduleTotals.inventario)}
                              </td>
                              <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                {formatBs(reportData.moduleTotals.cajaBanco)}
                              </td>
                              <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                {formatBs(reportData.moduleTotals.vencidos)}
                              </td>
                              <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                {formatBs(reportData.moduleTotals.compraConstruccion)}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap text-emerald-300">
                                {formatBs(reportData.moduleTotals.total)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Bonificaciones separado */}
                  <div className="rounded-2xl bg-[#EAF5EE] border border-[#CFE8D7] px-4 py-3 flex items-center justify-between gap-3 text-[#1B5E39]">
                    <div className="flex items-center gap-2.5">
                      <div className="h-8 w-8 rounded-lg bg-white/85 border border-[#A8D5BB] flex items-center justify-center shrink-0">
                        <Gift className="h-4 w-4" />
                      </div>
                      <div>
                        <span className="text-xs font-bold block">Bonificaciones (Separado)</span>
                        <span className="text-[11px] opacity-85">
                          {reportData.bonificacionesCount}{' '}
                          {reportData.bonificacionesCount === 1 ? 'registro' : 'registros'} sin
                          categoría
                        </span>
                      </div>
                    </div>
                    <span className="text-base font-bold tabular-nums whitespace-nowrap">
                      +{formatBs(reportData.bonificacionesTotal)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="rounded-2xl border border-slate-200 overflow-hidden">
                  <table className="w-full text-left border-separate border-spacing-0 text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="py-2.5 px-3">Categoría</th>
                        <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Reg.</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap text-slate-800">
                          Importe
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reportData.rows.map((row) => (
                        <tr key={row.categoria} className="hover:bg-slate-50/80 transition">
                          <td className="py-2 px-3 font-semibold text-slate-800">
                            {row.categoria}
                          </td>
                          <td className="py-2 px-2.5 text-right tabular-nums text-slate-500">
                            {row.count}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums font-bold whitespace-nowrap text-slate-900">
                            {formatBs(row.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-900 text-white tabular-nums text-xs font-bold border-t border-slate-300">
                        <td className="py-2.5 px-3 uppercase text-[11px] tracking-wider">
                          Total {reportData.origenLabel}
                        </td>
                        <td className="py-2.5 px-2.5 text-right">
                          {reportData.moduleTotals.count}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap text-emerald-300">
                          {formatBs(reportData.moduleTotals.total)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setShowReportView(false)}
                className="h-9 px-4 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE IMPRESIÓN / PDF */}
      <PrintDocumentModal document={printDoc} onClose={() => setPrintDoc(null)} />
    </div>
  );
};
