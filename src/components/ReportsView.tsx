import React, { useState, useEffect, useMemo } from 'react';
import {
  RefreshCw,
  Search,
  Filter,
  Calendar,
  Layers,
  Trash2,
  Edit3,
  Loader2,
  X,
  AlertTriangle,
  FileSpreadsheet,
  PackageMinus,
  Wallet,
  CalendarX,
  Hammer,
  Sparkles,
  ClipboardList,
  BarChart3,
} from 'lucide-react';
import {
  BackendOptions,
  RegistroItem,
  RegistroOrigen,
  UserRole,
} from '../types';
import {
  DEFAULT_OPTIONS,
  getAllSheetRecords,
  getOptions,
  parseSheetRow,
  updateRecord,
  deleteRecord,
} from '../api';
import { AdminElevationModal } from './AdminElevationModal';

interface ReportsViewProps {
  token: string | null;
  role: UserRole | null;
  onSuccessToast: (msg: string) => void;
  onErrorToast: (msg: string) => void;
  onSessionExpired: () => void;
  onElevateAdmin: (adminToken: string) => void;
}

const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const ORIGEN_FILTERS: { id: 'todos' | RegistroOrigen; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'todos', label: 'Todos', icon: ClipboardList },
  { id: 'Inventario', label: 'Inventario', icon: PackageMinus },
  { id: 'Efectivo y Banco', label: 'Efectivo y Banco', icon: Wallet },
  { id: 'Vencidos', label: 'Vencidos', icon: CalendarX },
  { id: 'Compra bienes y Construccion', label: 'Compra y Construcción', icon: Hammer },
  { id: 'Bonificaciones', label: 'Bonificaciones', icon: Sparkles },
];

function parseRecordDate(fechaStr: string | number): { year: number; month: number; day: number } | null {
  if (fechaStr === undefined || fechaStr === null || fechaStr === '') return null;
  const trimmed = String(fechaStr).trim();

  // Excel serial date (numeric string or number)
  if (/^\d{4,6}$/.test(trimmed)) {
    const serial = parseInt(trimmed, 10);
    if (!isNaN(serial) && serial > 30000) {
      const d = new Date(1899, 11, 30);
      d.setDate(d.getDate() + serial);
      if (!isNaN(d.getTime())) {
        return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
      }
    }
  }

  const cleanStr = trimmed.split('T')[0].split(' ')[0];
  const parts = cleanStr.split(/[-/.]/);
  if (parts.length === 3) {
    const p0 = parseInt(parts[0], 10);
    const p1 = parseInt(parts[1], 10);
    const p2 = parseInt(parts[2], 10);

    if (!isNaN(p0) && !isNaN(p1) && !isNaN(p2)) {
      if (parts[0].length === 4) {
        // YYYY-MM-DD
        return { year: p0, month: p1, day: p2 };
      } else if (parts[2].length === 4) {
        // DD/MM/YYYY vs MM/DD/YYYY
        if (p0 > 12 && p1 <= 12) {
          // p0 cannot be month (>12), so p0 is day, p1 is month -> DD/MM/YYYY
          return { year: p2, month: p1, day: p0 };
        } else if (p1 > 12 && p0 <= 12) {
          // p1 cannot be month (>12), so p1 is day, p0 is month -> MM/DD/YYYY
          return { year: p2, month: p0, day: p1 };
        } else {
          // Default to DD/MM/YYYY in Bolivia/LatAm
          return { year: p2, month: p1, day: p0 };
        }
      } else if (parts[2].length === 2) {
        // YY format
        const fullYear = p2 < 50 ? 2000 + p2 : 1900 + p2;
        return { year: fullYear, month: p1, day: p0 };
      }
    }
  }

  const d = new Date(trimmed);
  if (!isNaN(d.getTime()) && d.getFullYear() > 2000 && d.getFullYear() < 2100) {
    return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
  }

  return null;
}

/**
 * Obtiene la marca de tiempo (timestamp) en milisegundos para comparar y ordenar fechas
 */
function getRecordTimestamp(fechaStr: string): number {
  if (!fechaStr) return 0;
  const parsed = parseRecordDate(fechaStr);
  if (parsed) {
    return new Date(parsed.year, parsed.month - 1, parsed.day || 1).getTime();
  }
  const t = new Date(fechaStr).getTime();
  return isNaN(t) ? 0 : t;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  token,
  role,
  onSuccessToast,
  onErrorToast,
  onElevateAdmin,
}) => {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [records, setRecords] = useState<RegistroItem[]>([]);

  // Filter States
  const [selectedOrigen, setSelectedOrigen] = useState<'todos' | RegistroOrigen>('todos');
  const [periodo, setPeriodo] = useState<'todo' | 'mes' | 'anio'>('todo');
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(new Date().getMonth() + 1);
  const [selectedDetalle, setSelectedDetalle] = useState<string>('todos');
  const [searchQuery, setSearchQuery] = useState('');

  // Dynamic Report Modal State
  const [showReportModal, setShowReportModal] = useState(false);

  // Module Categories (same source as RegisterForms)
  const [moduleOptions, setModuleOptions] = useState<BackendOptions>(DEFAULT_OPTIONS);

  // Admin Elevation Modal for Edit/Delete
  const [showAdminElevation, setShowAdminElevation] = useState(false);
  const [pendingAdminAction, setPendingAdminAction] = useState<(() => void) | null>(null);

  // Edit State
  const [editingItem, setEditingItem] = useState<RegistroItem | null>(null);
  const [editForm, setEditForm] = useState<{
    fecha: string;
    producto: string;
    detalle: string;
    cantidad: number | string;
    precio: number | string;
    precioCompra: number | string;
    precioVenta: number | string;
    monto: number | string;
  }>({
    fecha: '',
    producto: '',
    detalle: '',
    cantidad: 1,
    precio: 0,
    precioCompra: 0,
    precioVenta: 0,
    monto: 0,
  });
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Delete State
  const [deletingItem, setDeletingItem] = useState<{
    record: RegistroItem;
    label: string;
  } | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  // Load All Records (No session dependency)
  const loadData = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const res = await getAllSheetRecords(token);
      if (res.registros && res.registros.length > 0) {
        setRecords(res.registros);
      } else if (!res.success && Object.keys(res.errors).length > 0) {
        const firstErr = Object.values(res.errors)[0];
        // Never invalidate session or kick user out for consultation!
        console.warn('Advertencia al consultar hojas remotas:', firstErr);
        if (records.length === 0) {
          onErrorToast('No se pudieron obtener todos los registros de Google Sheets.');
        }
      }
    } catch (err: unknown) {
      console.warn('Error de red al consultar registros:', err);
      onErrorToast(err instanceof Error ? err.message : 'Error al consultar registros');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    let mounted = true;
    getOptions(token).then((opts) => {
      if (mounted) {
        setModuleOptions(opts);
      }
    });
    return () => {
      mounted = false;
    };
  }, [token]);

  // Detect available years from records
  const availableYears = useMemo(() => {
    const years = new Set<number>();
    years.add(new Date().getFullYear());
    records.forEach((r) => {
      const parsed = parseRecordDate(r.fecha);
      if (parsed && parsed.year > 2000 && parsed.year < 2100) {
        years.add(parsed.year);
      }
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [records]);

  // Unique details for filter based on current origen
  const availableDetalles = useMemo(() => {
    if (selectedOrigen === 'Bonificaciones') {
      return [];
    }
    const set = new Set<string>();
    records.forEach((r) => {
      // Excluir completamente registros de Bonificaciones de todos los selectores de categorías y detalles
      if (r.origen === 'Bonificaciones' || r.hoja === 'Bonificaciones') return;

      if (selectedOrigen === 'todos' || r.origen === selectedOrigen) {
        if (r.detalle && r.detalle !== 'DETALLE') {
          const trimmed = r.detalle.trim();
          if (trimmed) {
            set.add(trimmed);
          }
        }
      }
    });
    return Array.from(set).sort();
  }, [records, selectedOrigen]);

  // Filtered & Sorted Records: all categories mixed and sorted by date from newest to oldest
  const filteredRecords = useMemo(() => {
    const list = records.filter((r) => {
      // 1. Origen filter
      if (selectedOrigen !== 'todos' && r.origen !== selectedOrigen) {
        return false;
      }

      // 2. Periodo filter
      if (periodo !== 'todo') {
        const parsed = parseRecordDate(r.fecha);
        if (parsed) {
          if (parsed.year !== selectedYear) return false;
          if (periodo === 'mes' && parsed.month !== selectedMonth) return false;
        }
      }

      // 3. Detalle filter
      if (selectedDetalle !== 'todos') {
        // Los registros de Bonificaciones no tienen categoría; si se filtra por categoría se excluyen
        if (r.origen === 'Bonificaciones' || r.hoja === 'Bonificaciones') return false;
        if (r.detalle !== selectedDetalle) return false;
      }

      // 4. Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesProd = r.producto ? r.producto.toLowerCase().includes(q) : false;
        const matchesDet = r.detalle ? r.detalle.toLowerCase().includes(q) : false;
        const matchesOrig = r.origen.toLowerCase().includes(q);
        const matchesDate = r.fecha.includes(q);
        if (!matchesProd && !matchesDet && !matchesOrig && !matchesDate) return false;
      }

      return true;
    });

    // Ordenar todos los registros mezclados por fecha real, del más reciente al más antiguo
    return list.sort((a, b) => {
      const timeA = getRecordTimestamp(a.fecha);
      const timeB = getRecordTimestamp(b.fecha);
      if (timeB !== timeA) {
        return timeB - timeA;
      }
      return 0;
    });
  }, [records, selectedOrigen, periodo, selectedYear, selectedMonth, selectedDetalle, searchQuery]);

  // Totals calculations
  const totals = useMemo(() => {
    let general = 0;
    let inv = 0;
    let caja = 0;
    let venc = 0;
    let compra = 0;
    let bon = 0;

    filteredRecords.forEach((r) => {
      const m = Number(r.monto) || 0;
      general += m;
      if (r.origen === 'Inventario') inv += m;
      else if (r.origen === 'Efectivo y Banco') caja += m;
      else if (r.origen === 'Vencidos') venc += m;
      else if (r.origen === 'Compra bienes y Construccion') compra += m;
      else if (r.origen === 'Bonificaciones') bon += m;
    });

    return {
      general,
      inventario: inv,
      cajaBanco: caja,
      vencidos: venc,
      compraConstruccion: compra,
      bonificaciones: bon,
    };
  }, [filteredRecords]);

  // Dynamic Report Calculation (respects selectedOrigen and period: Todo / Por Mes / Por Año)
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

    records.forEach((r) => {
      // Period filter (same date logic as filteredRecords)
      if (periodo !== 'todo') {
        const parsed = parseRecordDate(r.fecha);
        if (parsed) {
          if (parsed.year !== selectedYear) return;
          if (periodo === 'mes' && parsed.month !== selectedMonth) return;
        }
      }

      const monto = Number(r.monto) || 0;

      // Bonificaciones have no category and are tracked separately
      if (r.origen === 'Bonificaciones' || r.hoja === 'Bonificaciones') {
        if (selectedOrigen === 'todos' || selectedOrigen === 'Bonificaciones') {
          bonificacionesTotal += monto;
          bonificacionesCount += 1;
        }
        return;
      }

      // Respect selected module tab when not in 'todos'
      if (selectedOrigen !== 'todos' && r.origen !== selectedOrigen) {
        return;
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
    });

    const rows = Array.from(categoryMap.values()).sort(
      (a, b) => b.total - a.total || a.categoria.localeCompare(b.categoria, 'es')
    );

    const periodLabel =
      periodo === 'todo'
        ? 'Todo el historial'
        : periodo === 'mes'
          ? `${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}`
          : `Año ${selectedYear}`;

    const origenLabel =
      ORIGEN_FILTERS.find((f) => f.id === selectedOrigen)?.label || 'Todos';

    return {
      rows,
      moduleTotals,
      bonificacionesTotal,
      bonificacionesCount,
      periodLabel,
      origenLabel,
    };
  }, [records, selectedOrigen, periodo, selectedYear, selectedMonth]);

  // Admin Guard Wrapper for Edit & Delete
  const executeAdminAction = (action: () => void) => {
    if (role === 'admin') {
      action();
    } else {
      setPendingAdminAction(() => action);
      setShowAdminElevation(true);
    }
  };

  // Resolve category options for a given sheet (matches RegisterForms)
  const getCategoryOptionsForHoja = (hoja: string): string[] => {
    if (hoja === 'Retiro de inventario') return moduleOptions.inventario;
    if (hoja === 'Gastos de Caja y Banco') return moduleOptions.caja;
    if (hoja === 'Compra bienes y Construccion') return moduleOptions.compra;
    return [];
  };

  // Start Edit
  const handleStartEdit = (record: RegistroItem) => {
    executeAdminAction(() => {
      const rawDetalle = (record.detalle || '').trim();
      const opts = getCategoryOptionsForHoja(record.hoja);
      let resolvedDetalle = rawDetalle;

      if (opts.length > 0 && rawDetalle) {
        const exactMatch = opts.find((o) => o === rawDetalle);
        if (exactMatch) {
          resolvedDetalle = exactMatch;
        } else {
          const caseMatch = opts.find((o) => o.toLowerCase() === rawDetalle.toLowerCase());
          if (caseMatch) {
            resolvedDetalle = caseMatch;
          }
        }
      }

      setEditingItem(record);
      setEditForm({
        fecha: record.fecha || '',
        producto: record.producto || '',
        detalle: resolvedDetalle,
        cantidad: record.cantidad ?? 1,
        precio: record.precio ?? record.monto,
        precioCompra: record.precioCompra ?? 0,
        precioVenta: record.precioVenta ?? 0,
        monto: record.monto,
      });
    });
  };

  // Start Delete
  const handleStartDelete = (record: RegistroItem) => {
    executeAdminAction(() => {
      const label = record.origen === 'Bonificaciones'
        ? `${record.producto || 'Bonificación'} - Bs ${Number(record.monto).toFixed(2)} (${record.fecha})`
        : (record.producto
            ? `${record.producto} - Bs ${Number(record.monto).toFixed(2)} (${record.fecha}) [${record.origen}]`
            : `${record.detalle} - Bs ${Number(record.monto).toFixed(2)} (${record.fecha}) [${record.origen}]`);
      setDeletingItem({ record, label });
    });
  };

  // Save Edit
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;

    setEditSubmitting(true);
    try {
      const { hoja, row } = editingItem;
      let valores: (string | number)[] = [];

      if (hoja === 'Retiro de inventario') {
        const cant = Number(editForm.cantidad) || 1;
        const prec = Number(editForm.precio) || 0;
        const tot = cant * prec;
        valores = [editForm.fecha, cant, editForm.producto.trim(), editForm.detalle.trim(), prec, tot];
      } else if (hoja === 'Gastos de Caja y Banco') {
        valores = [editForm.fecha, editForm.producto.trim(), editForm.detalle.trim(), Number(editForm.precio) || 0];
      } else if (hoja === 'Vencidos') {
        const cant = Number(editForm.cantidad) || 0;
        const pCompra = Number(editForm.precioCompra) || 0;
        const pVenta = Number(editForm.precioVenta) || 0;
        const perdida = (pCompra - pVenta) * cant;
        valores = [editForm.fecha, cant, editForm.producto.trim(), pCompra, pVenta, perdida];
      } else if (hoja === 'Compra bienes y Construccion') {
        valores = [editForm.fecha, editForm.producto.trim(), editForm.detalle.trim(), Number(editForm.precio) || 0];
      } else if (hoja === 'Bonificaciones') {
        const desc = (editForm.producto || editForm.detalle).trim();
        valores = [editForm.fecha, desc, Number(editForm.monto) || 0];
      } else {
        valores = [editForm.fecha, editForm.producto.trim(), editForm.detalle.trim(), Number(editForm.precio) || 0];
      }

      const res = await updateRecord(token || '', hoja, row, valores);
      if (res.success) {
        const updatedItem = parseSheetRow(hoja, editingItem.origen, row, valores);
        if (updatedItem) {
          setRecords((prev) =>
            prev.map((item) => (item.id === editingItem.id ? updatedItem : item))
          );
        }
        onSuccessToast('Registro actualizado en Google Sheets.');
        setEditingItem(null);
        loadData(true);
      } else {
        onErrorToast(res.error || 'Error al actualizar registro.');
      }
    } catch (err: unknown) {
      onErrorToast(err instanceof Error ? err.message : 'Error al guardar');
    } finally {
      setEditSubmitting(false);
    }
  };

  // Confirm Delete
  const handleConfirmDelete = async () => {
    if (!deletingItem) return;

    setDeleteSubmitting(true);
    try {
      const res = await deleteRecord(token || '', deletingItem.record.hoja, deletingItem.record.row);
      if (res.success) {
        onSuccessToast('Registro eliminado de Google Sheets.');
        setDeletingItem(null);
        loadData(true);
      } else {
        onErrorToast(res.error || 'Error al eliminar el registro.');
      }
    } catch (err: unknown) {
      onErrorToast(err instanceof Error ? err.message : 'Error al eliminar');
    } finally {
      setDeleteSubmitting(false);
    }
  };

  // Badge styler for origen
  const getOrigenBadge = (origen: RegistroOrigen) => {
    switch (origen) {
      case 'Inventario':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      case 'Efectivo y Banco':
        return 'bg-sky-100 text-sky-800 border-sky-200';
      case 'Vencidos':
        return 'bg-amber-100 text-amber-800 border-amber-200';
      case 'Compra bienes y Construccion':
        return 'bg-purple-100 text-purple-800 border-purple-200';
      case 'Bonificaciones':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      default:
        return 'bg-slate-100 text-slate-800 border-slate-200';
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-2 sm:px-4 py-4 space-y-4">
      {/* Title & Refresh */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <ClipboardList className="h-6 w-6 text-wine-700" />
            Registros
          </h2>
          <p className="text-xs text-slate-500">
            Consulta general de todos los módulos sincronizados con Google Sheets
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowReportModal(true)}
            disabled={loading}
            className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-wine-700 hover:bg-wine-600 text-white text-xs font-semibold shadow-xs active:scale-95 transition cursor-pointer disabled:opacity-60"
            title="Ver reporte agrupado por categorías y módulos"
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>Reporte</span>
          </button>

          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={loading || refreshing}
            className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold shadow-xs hover:bg-slate-50 active:scale-95 transition cursor-pointer"
            title="Actualizar datos desde Google Sheets"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-wine-700 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
        </div>
      </div>

      {/* Origen Filter Pills (Inventario, Efectivo y Banco, Vencidos, etc.) */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
        {ORIGEN_FILTERS.map((tab) => {
          const Icon = tab.icon;
          const isSelected = selectedOrigen === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => {
                setSelectedOrigen(tab.id);
                setSelectedDetalle('todos');
              }}
              className={`flex items-center gap-1.5 py-1.5 px-3 rounded-xl text-xs font-bold shrink-0 transition ${
                isSelected
                  ? 'bg-wine-700 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200/90 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Metrics Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {/* Total General */}
        <div className="col-span-2 sm:col-span-1 bg-gradient-to-br from-wine-900 to-slate-900 text-white p-3 rounded-2xl shadow-md border border-wine-800">
          <span className="text-[10px] font-bold text-wine-300 uppercase tracking-wider block">
            Total General ({filteredRecords.length})
          </span>
          <div className="text-xl sm:text-2xl font-black font-mono text-white mt-0.5">
            Bs {totals.general.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>

        {/* Breakdown Items */}
        <div className="bg-white p-2.5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-center">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500 inline-block" /> Inventario
          </span>
          <span className="text-sm sm:text-base font-black font-mono text-slate-900 mt-0.5">
            Bs {totals.inventario.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>

        <div className="bg-white p-2.5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-center">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-sky-500 inline-block" /> Efectivo y Banco
          </span>
          <span className="text-sm sm:text-base font-black font-mono text-slate-900 mt-0.5">
            Bs {totals.cajaBanco.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>

        <div className="bg-white p-2.5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-center">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-500 inline-block" /> Vencidos (Pérdida)
          </span>
          <span className="text-sm sm:text-base font-black font-mono text-slate-900 mt-0.5">
            Bs {totals.vencidos.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>

        {/* Extra totals if selected or in larger screens */}
        {(selectedOrigen === 'todos' || selectedOrigen === 'Compra bienes y Construccion' || selectedOrigen === 'Bonificaciones') && (
          <>
            <div className="col-span-1 bg-white p-2.5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-center">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-purple-500 inline-block" /> Compra / Constr.
              </span>
              <span className="text-sm sm:text-base font-black font-mono text-slate-900 mt-0.5">
                Bs {totals.compraConstruccion.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>

            <div className="col-span-1 bg-white p-2.5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-center">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-600 inline-block" /> Bonificaciones
              </span>
              <span className="text-sm sm:text-base font-black font-mono text-slate-900 mt-0.5">
                Bs {totals.bonificaciones.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </>
        )}
      </div>

      {/* Filters & Search Row (Compact) */}
      <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          {/* Period selector */}
          <div className="sm:col-span-2">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1 flex items-center gap-1">
              <Calendar className="h-3 w-3 text-wine-700" /> Período
            </label>
            <div className="grid grid-cols-3 gap-1 bg-slate-100 p-0.5 rounded-xl">
              <button
                onClick={() => setPeriodo('todo')}
                className={`py-1 text-[11px] font-bold rounded-lg transition ${
                  periodo === 'todo' ? 'bg-white text-wine-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Todo
              </button>
              <button
                onClick={() => setPeriodo('mes')}
                className={`py-1 text-[11px] font-bold rounded-lg transition ${
                  periodo === 'mes' ? 'bg-white text-wine-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Por Mes
              </button>
              <button
                onClick={() => setPeriodo('anio')}
                className={`py-1 text-[11px] font-bold rounded-lg transition ${
                  periodo === 'anio' ? 'bg-white text-wine-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Por Año
              </button>
            </div>
          </div>

          {/* Month / Year dropdowns */}
          {periodo === 'mes' && (
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Mes</label>
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                className="w-full h-8 rounded-xl border border-slate-300 bg-slate-50 px-2 text-xs font-semibold text-slate-800 focus:bg-white focus:border-wine-700 focus:outline-none"
              >
                {MONTH_NAMES.map((name, idx) => (
                  <option key={name} value={idx + 1}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {periodo !== 'todo' && (
            <div className={periodo === 'anio' ? 'sm:col-span-2' : ''}>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Año</label>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="w-full h-8 rounded-xl border border-slate-300 bg-slate-50 px-2 text-xs font-semibold text-slate-800 focus:bg-white focus:border-wine-700 focus:outline-none"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Detalle Filter & Text Search */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-100">
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1 flex items-center gap-1">
              <Filter className="h-3 w-3 text-slate-400" /> Detalle / Categoría
            </label>
            <select
              value={selectedDetalle}
              onChange={(e) => setSelectedDetalle(e.target.value)}
              disabled={selectedOrigen === 'Bonificaciones'}
              className="w-full h-8 rounded-xl border border-slate-300 bg-slate-50 px-2 text-xs font-medium text-slate-800 focus:bg-white focus:border-wine-700 focus:outline-none disabled:opacity-50 disabled:bg-slate-100"
            >
              {selectedOrigen === 'Bonificaciones' ? (
                <option value="todos">Sin categorías (Bonificaciones)</option>
              ) : (
                <>
                  <option value="todos">Todos los detalles ({availableDetalles.length})</option>
                  {availableDetalles.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </>
              )}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1 flex items-center gap-1">
              <Search className="h-3 w-3 text-slate-400" /> Buscar
            </label>
            <div className="relative">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por producto, detalle o fecha..."
                className="w-full h-8 rounded-xl border border-slate-300 bg-slate-50 pl-8 pr-7 text-xs font-medium text-slate-800 focus:bg-white focus:border-wine-700 focus:outline-none placeholder:text-slate-400"
              />
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* COMPACT RECORDS LIST */}
      <div>
        <div className="flex items-center justify-between mb-2 px-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            {filteredRecords.length} registros listados
          </span>
          {role !== 'admin' && (
            <span className="text-[10px] text-amber-700 font-semibold flex items-center gap-1">
              Editar / eliminar solicita clave admin
            </span>
          )}
        </div>

        {loading ? (
          <div className="py-12 text-center bg-white rounded-2xl shadow-xs border border-slate-200">
            <Loader2 className="h-7 w-7 animate-spin text-wine-700 mx-auto" />
            <p className="mt-2 text-xs text-slate-600 font-semibold">
              Cargando registros desde Google Sheets...
            </p>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="py-12 text-center bg-white rounded-2xl shadow-xs border border-slate-200 p-4">
            <FileSpreadsheet className="h-9 w-9 text-slate-300 mx-auto" />
            <h4 className="mt-2 text-sm font-bold text-slate-700">No hay registros para este filtro</h4>
            <p className="text-xs text-slate-400 mt-0.5">
              Pruebe cambiando los filtros de período, detalle o módulo.
            </p>
          </div>
        ) : (
          /* Dense, compact list layout */
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs divide-y divide-slate-100 overflow-hidden">
            {filteredRecords.map((item) => (
              <div
                key={item.id}
                className="py-2 px-3 hover:bg-slate-50/90 transition flex items-center justify-between gap-2.5 text-xs"
              >
                {/* Left Section: Badge + Date + Product / Detail */}
                {item.origen === 'Bonificaciones' ? (
                  <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2.5">
                    <span className="text-[11px] font-semibold text-slate-400 whitespace-nowrap shrink-0">
                      {item.fecha}
                    </span>
                    <span className="font-bold text-slate-900 truncate min-w-0 flex-1">
                      {item.producto || 'Sin descripción'}
                    </span>
                  </div>
                ) : (
                  <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2.5">
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold tracking-tight border ${getOrigenBadge(
                          item.origen
                        )}`}
                      >
                        {item.origen}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-400 whitespace-nowrap">
                        {item.fecha}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-900 truncate">
                          {item.producto || item.detalle || 'Sin descripción'}
                        </span>
                        {item.detalle && item.producto && (
                          <span className="text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded font-medium truncate">
                            {item.detalle}
                          </span>
                        )}
                      </div>

                      {/* Compact Sub-details: cantidad, precio unitario, precios vencidos */}
                      <div className="flex items-center gap-2 text-[10px] text-slate-400 flex-wrap mt-0.5">
                        {item.cantidad !== undefined && item.cantidad > 0 && (
                          <span>
                            Cant: <strong className="text-slate-600 font-mono">{item.cantidad}</strong>
                          </span>
                        )}
                        {item.precio !== undefined && item.precio > 0 && (
                          <span>
                            P.U: <strong className="text-slate-600 font-mono">Bs {Number(item.precio).toFixed(2)}</strong>
                          </span>
                        )}
                        {item.precioCompra !== undefined && item.precioCompra > 0 && (
                          <span>
                            Compra: Bs {Number(item.precioCompra).toFixed(2)}
                            {item.precioVenta ? ` | Venta: Bs ${Number(item.precioVenta).toFixed(2)}` : ''}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Right Section: Monto + Actions */}
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <span
                      className={`text-xs sm:text-sm font-black font-mono whitespace-nowrap ${
                        item.origen === 'Bonificaciones' ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {item.origen === 'Bonificaciones' ? '+' : ''} Bs{' '}
                      {Number(item.monto).toLocaleString('es-BO', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>

                  {/* Compact Action Buttons */}
                  <div className="flex items-center gap-0.5">
                    <button
                      onClick={() => handleStartEdit(item)}
                      className="p-1 rounded-lg text-slate-400 hover:text-wine-700 hover:bg-wine-50 transition"
                      title="Editar registro"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => handleStartDelete(item)}
                      className="p-1 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition"
                      title="Eliminar registro"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* EDIT MODAL (Sheet-aware) */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white p-5 sm:p-6 shadow-2xl border border-slate-100 animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                <Edit3 className="h-4 w-4 text-wine-700" />
                Editar Registro ({editingItem.origen})
              </h3>
              <button
                onClick={() => setEditingItem(null)}
                className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Fecha</label>
                <input
                  type="text"
                  value={editForm.fecha}
                  onChange={(e) => setEditForm({ ...editForm, fecha: e.target.value })}
                  placeholder="DD/MM/YYYY o YYYY-MM-DD"
                  required
                  className="w-full h-10 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-medium text-slate-900 focus:bg-white focus:border-wine-700 focus:outline-none"
                />
              </div>

              {editingItem.origen === 'Bonificaciones' ? (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Descripción</label>
                  <input
                    type="text"
                    value={editForm.producto}
                    onChange={(e) => setEditForm({ ...editForm, producto: e.target.value })}
                    required
                    placeholder="Descripción de la bonificación..."
                    className="w-full h-10 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-medium text-slate-900 focus:bg-white focus:border-wine-700 focus:outline-none"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Producto</label>
                    <input
                      type="text"
                      value={editForm.producto}
                      onChange={(e) => setEditForm({ ...editForm, producto: e.target.value })}
                      required
                      className="w-full h-10 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-medium text-slate-900 focus:bg-white focus:border-wine-700 focus:outline-none"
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
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          Detalle / Categoría
                        </label>
                        <select
                          value={editForm.detalle}
                          onChange={(e) => setEditForm({ ...editForm, detalle: e.target.value })}
                          required
                          className="w-full h-10 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-medium text-slate-900 focus:bg-white focus:border-wine-700 focus:outline-none"
                        >
                          {!editForm.detalle && (
                            <option value="" disabled>
                              Seleccione una categoría...
                            </option>
                          )}
                          {selectOptions.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })()}
                </>
              )}

              {/* Specific inputs for Retiro de Inventario */}
              {editingItem.hoja === 'Retiro de inventario' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Cantidad</label>
                    <input
                      type="number"
                      step="any"
                      min="0.0001"
                      value={editForm.cantidad}
                      onChange={(e) => setEditForm({ ...editForm, cantidad: e.target.value })}
                      required
                      className="w-full h-10 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-medium text-slate-900 focus:bg-white focus:border-wine-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Precio Unitario (Bs)</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={editForm.precio}
                      onChange={(e) => setEditForm({ ...editForm, precio: e.target.value })}
                      required
                      className="w-full h-10 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-medium text-slate-900 focus:bg-white focus:border-wine-700 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Specific inputs for Vencidos (Quantity + Decimal Support) */}
              {editingItem.hoja === 'Vencidos' && (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Cantidad</label>
                    <input
                      type="number"
                      step="any"
                      min="0.0001"
                      value={editForm.cantidad}
                      onChange={(e) => setEditForm({ ...editForm, cantidad: e.target.value })}
                      required
                      className="w-full h-10 rounded-xl border border-slate-300 bg-slate-50 px-2 text-xs font-medium text-slate-900 focus:bg-white focus:border-wine-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">P. Compra</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={editForm.precioCompra}
                      onChange={(e) => setEditForm({ ...editForm, precioCompra: e.target.value })}
                      required
                      className="w-full h-10 rounded-xl border border-slate-300 bg-slate-50 px-2 text-xs font-medium text-slate-900 focus:bg-white focus:border-wine-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">P. Venta</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={editForm.precioVenta}
                      onChange={(e) => setEditForm({ ...editForm, precioVenta: e.target.value })}
                      className="w-full h-10 rounded-xl border border-slate-300 bg-slate-50 px-2 text-xs font-medium text-slate-900 focus:bg-white focus:border-wine-700 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Gastos de Caja & Banco / Compra */}
              {(editingItem.hoja === 'Gastos de Caja y Banco' ||
                editingItem.hoja === 'Compra bienes y Construccion') && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Precio (Bs)</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={editForm.precio}
                    onChange={(e) => setEditForm({ ...editForm, precio: e.target.value })}
                    required
                    className="w-full h-10 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-medium text-slate-900 focus:bg-white focus:border-wine-700 focus:outline-none"
                  />
                </div>
              )}

              {/* Bonificaciones */}
              {editingItem.hoja === 'Bonificaciones' && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Monto (Bs)</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={editForm.monto}
                    onChange={(e) => setEditForm({ ...editForm, monto: e.target.value })}
                    required
                    className="w-full h-10 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-medium text-slate-900 focus:bg-white focus:border-wine-700 focus:outline-none"
                  />
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="flex-1 py-2 px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className="flex-1 py-2 px-3 rounded-xl bg-wine-700 hover:bg-wine-600 text-white text-xs font-bold shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {editSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar Cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE MODAL */}
      {deletingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl border border-slate-100 animate-in zoom-in-95">
            <div className="h-10 w-10 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mb-3">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">¿Eliminar este registro?</h3>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Esta acción eliminará permanentemente la fila {deletingItem.record.row} de la hoja{' '}
              <strong>{deletingItem.record.hoja}</strong> en Google Sheets:
            </p>
            <div className="mt-2 p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs font-semibold text-slate-800">
              {deletingItem.label}
            </div>

            <div className="flex gap-2 mt-4">
              <button
                type="button"
                onClick={() => setDeletingItem(null)}
                className="flex-1 py-2 px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleteSubmitting}
                className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {deleteSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ELEVATION MODAL (Required for Edit and Delete) */}
      <AdminElevationModal
        isOpen={showAdminElevation}
        onClose={() => {
          setShowAdminElevation(false);
          setPendingAdminAction(null);
        }}
        onElevated={(adminToken) => {
          onElevateAdmin(adminToken);
          if (pendingAdminAction) {
            pendingAdminAction();
            setPendingAdminAction(null);
          }
        }}
        title="Código de Administrador Requerido"
        description="Las funciones de edición y eliminación están protegidas. Ingrese la contraseña de administrador para continuar."
      />

      {/* DYNAMIC REPORT MODAL */}
      {showReportModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/70 backdrop-blur-xs"
          onClick={() => setShowReportModal(false)}
        >
          <div
            className={`w-full ${
              selectedOrigen === 'todos' ? 'max-w-3xl' : 'max-w-lg'
            } max-h-[90vh] flex flex-col rounded-3xl bg-white shadow-2xl border border-slate-100 overflow-hidden`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100 bg-slate-50/70">
              <div>
                <h3 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-wine-700" />
                  {selectedOrigen === 'Bonificaciones'
                    ? 'Reporte de Bonificaciones'
                    : 'Reporte por Categorías'}
                </h3>
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-wine-100 text-wine-800 border border-wine-200">
                    Módulo: {reportData.origenLabel}
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-white text-slate-700 border border-slate-200">
                    Período: {reportData.periodLabel}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="p-1.5 rounded-full text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition cursor-pointer"
                aria-label="Cerrar reporte"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {selectedOrigen === 'Bonificaciones' ? (
                <div className="bg-gradient-to-br from-emerald-50 to-emerald-100/50 border border-emerald-200 rounded-2xl p-5 flex items-center justify-between gap-4">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 block">
                      Total Bonificaciones
                    </span>
                    <p className="text-xs text-emerald-700/80 mt-0.5">
                      {reportData.bonificacionesCount}{' '}
                      {reportData.bonificacionesCount === 1 ? 'registro' : 'registros'} en{' '}
                      {reportData.periodLabel.toLowerCase()}
                    </p>
                  </div>
                  <div className="text-xl sm:text-2xl font-black font-mono text-emerald-800 whitespace-nowrap">
                    + Bs{' '}
                    {reportData.bonificacionesTotal.toLocaleString('es-BO', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                </div>
              ) : reportData.rows.length === 0 && reportData.bonificacionesCount === 0 ? (
                <div className="py-10 text-center bg-slate-50 rounded-2xl border border-slate-200/80 px-4">
                  <FileSpreadsheet className="h-8 w-8 text-slate-300 mx-auto" />
                  <h4 className="mt-2 text-sm font-bold text-slate-700">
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
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                              <th className="py-2.5 px-3">Categoría</th>
                              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Inventario</th>
                              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Efectivo y Banco</th>
                              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Vencidos</th>
                              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Compra y Constr.</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap text-slate-800">Total</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {reportData.rows.map((row) => (
                              <tr key={row.categoria} className="hover:bg-slate-50/80 transition">
                                <td className="py-2 px-3 font-bold text-slate-800">
                                  {row.categoria}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap text-slate-600">
                                  {row.inventario > 0
                                    ? `Bs ${row.inventario.toLocaleString('es-BO', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}`
                                    : '—'}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap text-slate-600">
                                  {row.cajaBanco > 0
                                    ? `Bs ${row.cajaBanco.toLocaleString('es-BO', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}`
                                    : '—'}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap text-slate-600">
                                  {row.vencidos > 0
                                    ? `Bs ${row.vencidos.toLocaleString('es-BO', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}`
                                    : '—'}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap text-slate-600">
                                  {row.compraConstruccion > 0
                                    ? `Bs ${row.compraConstruccion.toLocaleString('es-BO', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}`
                                    : '—'}
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-black whitespace-nowrap text-slate-900 bg-slate-50/60">
                                  Bs{' '}
                                  {row.total.toLocaleString('es-BO', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr className="bg-slate-900 text-white font-mono text-xs font-black border-t border-slate-300">
                              <td className="py-2.5 px-3 font-sans uppercase text-[11px] tracking-wider">
                                Total General
                              </td>
                              <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                Bs{' '}
                                {reportData.moduleTotals.inventario.toLocaleString('es-BO', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                              </td>
                              <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                Bs{' '}
                                {reportData.moduleTotals.cajaBanco.toLocaleString('es-BO', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                              </td>
                              <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                Bs{' '}
                                {reportData.moduleTotals.vencidos.toLocaleString('es-BO', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                              </td>
                              <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                Bs{' '}
                                {reportData.moduleTotals.compraConstruccion.toLocaleString('es-BO', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap text-wine-300">
                                Bs{' '}
                                {reportData.moduleTotals.total.toLocaleString('es-BO', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Bonificaciones separate summary */}
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 block">
                        Bonificaciones (Separado)
                      </span>
                      <span className="text-[11px] text-emerald-700/80">
                        {reportData.bonificacionesCount}{' '}
                        {reportData.bonificacionesCount === 1 ? 'registro' : 'registros'} sin categoría
                      </span>
                    </div>
                    <span className="text-sm sm:text-base font-black font-mono text-emerald-800 whitespace-nowrap">
                      + Bs{' '}
                      {reportData.bonificacionesTotal.toLocaleString('es-BO', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                </>
              ) : (
                /* Individual Module View */
                <div className="rounded-2xl border border-slate-200 overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        <th className="py-2.5 px-3">Categoría</th>
                        <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Reg.</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap text-slate-800">Importe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reportData.rows.map((row) => (
                        <tr key={row.categoria} className="hover:bg-slate-50/80 transition">
                          <td className="py-2 px-3 font-bold text-slate-800">
                            {row.categoria}
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono text-slate-500">
                            {row.count}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold whitespace-nowrap text-slate-900">
                            Bs{' '}
                            {row.total.toLocaleString('es-BO', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-900 text-white font-mono text-xs font-black border-t border-slate-300">
                        <td className="py-2.5 px-3 font-sans uppercase text-[11px] tracking-wider">
                          Total {reportData.origenLabel}
                        </td>
                        <td className="py-2.5 px-2.5 text-right">
                          {reportData.moduleTotals.count}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap text-wine-300">
                          Bs{' '}
                          {reportData.moduleTotals.total.toLocaleString('es-BO', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/60 flex justify-end">
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="py-2 px-4 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
