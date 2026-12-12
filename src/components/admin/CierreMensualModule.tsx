import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  Loader2,
  Lock,
  LockOpen,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  Acreedor,
  CierreEstado,
  CierreMensual,
  Deuda,
  HistorialPostCierreItem,
  PagoDeuda,
  Trabajador,
} from '../../types';
import { formatReceiptCurrency, MONTH_NAMES_ES } from '../../utils/adminFormat';
import { formatPeriodEs } from '../../utils/cierreMensual';
import {
  AuditOperationCategory,
  buildAuditDetailModel,
  isClosureLifecycleAuditItem,
  isPendingAuditAdjustment,
} from '../../utils/historialPostCierreHelpers';
import { CustomSelect } from '../CustomSelect';
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_BTN_SECONDARY,
  ADMIN_CARD_CLASS,
  ADMIN_FIN_TONE,
  ADMIN_STICKY_THEAD_ROW_CLASS,
  ADMIN_STICKY_TH_CLASS,
} from './AdminUiPrimitives';
import { ClosedMonthAuthModal } from './ClosedMonthAuthModal';
import { ConfirmDialog } from './ConfirmDialog';
import { AdminStickyScreenHeader } from './MobileSubScreenHeader';
import { useRegisterBackModal } from '../../hooks/useBackNavigation';

function formatTimestampBO(raw?: string): string {
  if (!raw) return '—';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return raw;
  return dt.toLocaleString('es-BO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface CierreMensualViewProps {
  cierres: CierreMensual[];
  loading?: boolean;
  onRefresh?: () => Promise<void>;
  onSetMonthEstado: (params: {
    anio: number;
    mes: number;
    estado: CierreEstado;
    passwordCierre: string;
  }) => Promise<{ success: boolean; error?: string }>;
}

export const CierreMensualModule: React.FC<CierreMensualViewProps> = ({
  cierres,
  loading = false,
  onRefresh,
  onSetMonthEstado,
}) => {
  const today = new Date();
  const [selectedYear, setSelectedYear] = useState<number>(today.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(today.getMonth() + 1);
  const [pendingAction, setPendingAction] = useState<{
    anio: number;
    mes: number;
    nextEstado: CierreEstado;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const yearOptions = useMemo(() => {
    const base = new Set<number>([
      today.getFullYear() - 1,
      today.getFullYear(),
      today.getFullYear() + 1,
    ]);
    for (const c of cierres) base.add(c.Anio);
    return Array.from(base).sort((a, b) => b - a);
  }, [cierres]);

  const cierreMap = useMemo(() => {
    const map = new Map<string, CierreMensual>();
    for (const c of cierres) {
      map.set(`${c.Anio}-${c.Mes}`, c);
    }
    return map;
  }, [cierres]);

  const selectedCierre = cierreMap.get(`${selectedYear}-${selectedMonth}`);
  const isSelectedClosed = selectedCierre?.Estado === 'CERRADO';

  const monthRows = useMemo(() => {
    return MONTH_NAMES_ES.map((name, idx) => {
      const mes = idx + 1;
      const entry = cierreMap.get(`${selectedYear}-${mes}`);
      return {
        mes,
        name,
        estado: (entry?.Estado || 'ABIERTO') as CierreEstado,
        entry,
      };
    });
  }, [cierreMap, selectedYear]);

  const openAuthFor = (anio: number, mes: number, nextEstado: CierreEstado) => {
    setModalError(null);
    setPendingAction({ anio, mes, nextEstado });
  };

  const handleConfirmEstado = async (passwordCierre: string) => {
    if (!pendingAction || submitting) return;
    setSubmitting(true);
    setModalError(null);
    try {
      const res = await onSetMonthEstado({
        anio: pendingAction.anio,
        mes: pendingAction.mes,
        estado: pendingAction.nextEstado,
        passwordCierre,
      });
      if (res.success) {
        setPendingAction(null);
      } else {
        setModalError(res.error || 'No se pudo actualizar el estado del mes.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-3">
      <AdminStickyScreenHeader
        title="Cierre mensual"
        subtitle={`Períodos de ${selectedYear}`}
        rightActions={
          onRefresh ? (
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={loading}
              title="Actualizar cierres"
              className="h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          ) : undefined
        }
      />

      {/* Control rápido por período */}
      <div className={`${ADMIN_CARD_CLASS} p-4 space-y-3.5`}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-900">Control de cierre mensual</h2>
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E40AF]" />}
          </div>
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
              isSelectedClosed
                ? 'border-slate-300 bg-slate-100 text-slate-800'
                : 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
            }`}
          >
            {isSelectedClosed ? (
              <Lock className="h-3.5 w-3.5 text-slate-700" />
            ) : (
              <LockOpen className="h-3.5 w-3.5 text-[#15803D]" />
            )}
            <span>{isSelectedClosed ? 'Cerrado' : 'Abierto'}</span>
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Mes</label>
            <CustomSelect
              value={String(selectedMonth)}
              onChange={(v) => setSelectedMonth(Number(v))}
              ariaLabel="Mes"
              options={MONTH_NAMES_ES.map((m, idx) => ({ value: String(idx + 1), label: m }))}
              size="md"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Año</label>
            <CustomSelect
              value={String(selectedYear)}
              onChange={(v) => setSelectedYear(Number(v))}
              ariaLabel="Año"
              options={yearOptions.map((y) => ({ value: String(y), label: String(y) }))}
              size="md"
            />
          </div>
          <div className="col-span-2 sm:col-span-1 flex sm:justify-end">
            {isSelectedClosed ? (
              <button
                type="button"
                onClick={() => openAuthFor(selectedYear, selectedMonth, 'ABIERTO')}
                className={`w-full sm:w-auto h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 ${ADMIN_BTN_SECONDARY}`}
              >
                <LockOpen className="h-4 w-4 text-emerald-600" />
                <span>Reabrir mes</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openAuthFor(selectedYear, selectedMonth, 'CERRADO')}
                className={`w-full sm:w-auto h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 ${ADMIN_BTN_PRIMARY}`}
              >
                <Lock className="h-4 w-4" />
                <span>Cerrar mes</span>
              </button>
            )}
          </div>
        </div>

        <p className="text-xs text-slate-600">
          {isSelectedClosed
            ? `${formatPeriodEs(selectedYear, selectedMonth)} está cerrado. Toda modificación posterior exigirá contraseña administrativa y quedará registrada en Ajustes al cierre.`
            : `${formatPeriodEs(selectedYear, selectedMonth)} está abierto para registros y modificaciones normales.`}
        </p>
      </div>

      {/* Tabla anual de los 12 meses */}
      <div className={`${ADMIN_CARD_CLASS} overflow-x-clip`}>
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-white rounded-t-2xl">
          <h3 className="text-sm font-bold text-slate-900">Estado por mes — {selectedYear}</h3>
        </div>
        <div className="overflow-x-clip">
        <table className="w-full text-left border-separate border-spacing-0 text-xs">
          <thead>
            <tr className={ADMIN_STICKY_THEAD_ROW_CLASS}>
              <th className={`py-2.5 px-3.5 ${ADMIN_STICKY_TH_CLASS}`}>Mes</th>
              <th className={`py-2.5 px-3 ${ADMIN_STICKY_TH_CLASS}`}>Estado</th>
              <th className={`py-2.5 px-3 hidden sm:table-cell ${ADMIN_STICKY_TH_CLASS}`}>
                Actualizado
              </th>
              <th className={`py-2.5 px-4 text-right whitespace-nowrap ${ADMIN_STICKY_TH_CLASS}`}>
                Acción
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {monthRows.map((row) => {
              const isClosed = row.estado === 'CERRADO';
              return (
                <tr key={row.mes} className="hover:bg-slate-50/70 transition">
                  <td className="py-2.5 px-3.5 font-semibold text-slate-900">{row.name}</td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                        isClosed
                          ? 'border-slate-300 bg-slate-100 text-slate-800'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      {isClosed ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
                      <span>{isClosed ? 'Cerrado' : 'Abierto'}</span>
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-slate-500 hidden sm:table-cell tabular-nums">
                    {formatTimestampBO(row.entry?.ActualizadoEn)}
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        openAuthFor(selectedYear, row.mes, isClosed ? 'ABIERTO' : 'CERRADO')
                      }
                      className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {isClosed ? (
                        <>
                          <LockOpen className="h-3.5 w-3.5 text-[#15803D]" />
                          <span>Reabrir</span>
                        </>
                      ) : (
                        <>
                          <Lock className="h-3.5 w-3.5 text-slate-700" />
                          <span>Cerrar</span>
                        </>
                      )}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>

      {/* Confirmación con passwordCierre para admin.cierres.estado */}
      <ClosedMonthAuthModal
        open={Boolean(pendingAction)}
        anio={pendingAction?.anio}
        mes={pendingAction?.mes}
        title={
          pendingAction?.nextEstado === 'CERRADO'
            ? `Cerrar ${formatPeriodEs(pendingAction.anio, pendingAction.mes)}`
            : `Reabrir ${formatPeriodEs(pendingAction?.anio || selectedYear, pendingAction?.mes || 1)}`
        }
        subtitle="Confirmación administrativa requerida"
        description={
          pendingAction?.nextEstado === 'CERRADO'
            ? 'Al cerrar este período, cualquier registro, edición o eliminación posterior exigirá contraseña administrativa y quedará auditado.'
            : 'Al reabrir este período, volverán a permitirse operaciones normales sin bloqueo de cierre.'
        }
        confirmLabel={
          pendingAction?.nextEstado === 'CERRADO' ? 'Confirmar cierre' : 'Confirmar reapertura'
        }
        submitting={submitting}
        error={modalError}
        onCancel={() => {
          if (!submitting) {
            setPendingAction(null);
            setModalError(null);
          }
        }}
        onConfirm={handleConfirmEstado}
      />
    </div>
  );
};

interface HistorialPostCierreModuleProps {
  items: HistorialPostCierreItem[];
  loading?: boolean;
  acreedores?: Acreedor[];
  deudas?: Deuda[];
  pagosDeudas?: PagoDeuda[];
  trabajadores?: Trabajador[];
  onRefresh?: () => Promise<void>;
  onMarkContabilizado: (id: string) => Promise<void>;
}

function getOperationBadgeStyle(category: AuditOperationCategory): string {
  switch (category) {
    case 'importacion':
      return 'border-violet-200 bg-violet-50 text-violet-800';
    case 'creacion':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    case 'modificacion':
      return 'border-blue-200 bg-blue-50 text-[#1E40AF]';
    case 'eliminacion':
      return 'border-rose-200 bg-rose-50 text-[#B91C1C]';
    case 'cierre':
      return 'border-slate-300 bg-slate-100 text-slate-800';
    case 'reapertura':
      return 'border-teal-200 bg-teal-50 text-teal-800';
  }
}

export const HistorialPostCierreModule: React.FC<HistorialPostCierreModuleProps> = ({
  items,
  loading = false,
  acreedores = [],
  deudas = [],
  pagosDeudas = [],
  trabajadores = [],
  onRefresh,
  onMarkContabilizado,
}) => {
  const [filterEstado, setFilterEstado] = useState<'pendientes' | 'contabilizados' | 'todos'>(
    'pendientes'
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detailItemId, setDetailItemId] = useState<string | null>(null);
  const [confirmMarkItemId, setConfirmMarkItemId] = useState<string | null>(null);

  useRegisterBackModal(Boolean(detailItemId), () => setDetailItemId(null));

  const enrichedItems = useMemo(() => {
    const ctx = { acreedores, deudas, pagosDeudas, trabajadores };
    return items.map((item) => ({
      item,
      model: buildAuditDetailModel(item, ctx),
      isClosure: isClosureLifecycleAuditItem(item),
      isPending: isPendingAuditAdjustment(item),
    }));
  }, [items, acreedores, deudas, pagosDeudas, trabajadores]);

  const pendingCount = useMemo(
    () => enrichedItems.filter((entry) => entry.isPending).length,
    [enrichedItems]
  );

  const contabilizadosCount = useMemo(
    () => enrichedItems.filter((entry) => !entry.isClosure && entry.item.Contabilizado).length,
    [enrichedItems]
  );

  const filteredItems = useMemo(() => {
    return enrichedItems.filter((entry) => {
      if (filterEstado === 'pendientes') return entry.isPending;
      if (filterEstado === 'contabilizados') return !entry.isClosure && entry.item.Contabilizado;
      return true;
    });
  }, [enrichedItems, filterEstado]);

  const activeDetail = useMemo(
    () => enrichedItems.find((e) => e.item.ID === detailItemId) || null,
    [enrichedItems, detailItemId]
  );

  const handleConfirmMark = async () => {
    if (!confirmMarkItemId || busyId) return;
    const targetId = confirmMarkItemId;
    setBusyId(targetId);
    try {
      await onMarkContabilizado(targetId);
      setConfirmMarkItemId(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-3">
      <AdminStickyScreenHeader
        title="Ajustes al cierre"
        subtitle={
          pendingCount > 0
            ? `${pendingCount} pendiente${pendingCount === 1 ? '' : 's'} de contabilizar`
            : 'Sin ajustes pendientes de contabilizar'
        }
        rightActions={
          onRefresh ? (
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={loading}
              title="Actualizar ajustes al cierre"
              className="h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          ) : undefined
        }
      />

      <div className={`${ADMIN_CARD_CLASS} p-3.5 flex flex-wrap items-center justify-between gap-2.5`}>
        <div className="flex items-center gap-2.5">
          <span className="text-sm font-bold text-slate-900">
            Ajustes al cierre
          </span>
          <span
            className={`text-xs font-semibold tabular-nums ${
              pendingCount > 0 ? ADMIN_FIN_TONE.warningText : ADMIN_FIN_TONE.zeroText
            }`}
          >
            ({pendingCount} pendiente{pendingCount === 1 ? '' : 's'})
          </span>
          {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E40AF]" />}
        </div>

        <div className="flex items-center gap-2">
          <CustomSelect
            value={filterEstado}
            onChange={(v) => setFilterEstado(v as 'pendientes' | 'contabilizados' | 'todos')}
            ariaLabel="Filtrar estado"
            size="sm"
            className="min-w-[175px]"
            options={[
              { value: 'pendientes', label: `Pendientes (${pendingCount})` },
              { value: 'contabilizados', label: `Contabilizados (${contabilizadosCount})` },
              { value: 'todos', label: `Todos (${items.length})` },
            ]}
          />
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <div className={`${ADMIN_CARD_CLASS} py-12 px-4 text-center`}>
          <ClipboardCheck className="h-8 w-8 text-slate-300 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-slate-700">
            {filterEstado === 'pendientes'
              ? 'No hay ajustes pendientes de contabilizar.'
              : filterEstado === 'contabilizados'
                ? 'No hay ajustes contabilizados.'
                : 'No hay registros en Ajustes al cierre.'}
          </p>
        </div>
      ) : (
        <div className={`${ADMIN_CARD_CLASS} overflow-hidden`}>
          {/* Tabla de escritorio compacta (encaja en 1280px sin recortar botones; scroll horizontal seguro en pantallas medianas) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-separate border-spacing-0 text-[11.5px]">
              <thead>
                <tr className={ADMIN_STICKY_THEAD_ROW_CLASS}>
                  <th className={`py-2.5 px-2 whitespace-nowrap ${ADMIN_STICKY_TH_CLASS}`}>
                    Fecha
                  </th>
                  <th className={`py-2.5 px-2 whitespace-nowrap ${ADMIN_STICKY_TH_CLASS}`}>
                    Período
                  </th>
                  <th className={`py-2.5 px-2 whitespace-nowrap ${ADMIN_STICKY_TH_CLASS}`}>
                    Módulo
                  </th>
                  <th className={`py-2.5 px-2 whitespace-nowrap ${ADMIN_STICKY_TH_CLASS}`}>
                    Operación
                  </th>
                  <th className={`py-2.5 px-2 ${ADMIN_STICKY_TH_CLASS}`}>
                    Resumen del cambio
                  </th>
                  <th className={`py-2.5 px-2 whitespace-nowrap ${ADMIN_STICKY_TH_CLASS}`}>
                    Estado
                  </th>
                  <th className={`py-2.5 px-2 text-right whitespace-nowrap ${ADMIN_STICKY_TH_CLASS}`}>
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map(({ item, model, isClosure }) => {
                  const formattedTs = formatTimestampBO(item.Fecha);
                  const [tsDate, ...tsRest] = formattedTs.split(/\s+/);
                  const tsTime = tsRest.join(' ');
                  return (
                    <tr
                      key={item.ID}
                      className="hover:bg-slate-50/75 transition align-middle"
                    >
                      <td className="py-2 px-2 text-slate-600 tabular-nums whitespace-nowrap leading-tight">
                        <div className="font-medium text-slate-700">{tsDate || formattedTs}</div>
                        {tsTime && <div className="text-[10.5px] text-slate-400">{tsTime}</div>}
                      </td>
                      <td className="py-2 px-2 font-semibold text-slate-800 whitespace-nowrap">
                        {model.periodLabel}
                      </td>
                      <td className="py-2 px-2 font-medium text-slate-800 leading-tight max-w-[115px]">
                        {model.moduleLabel}
                      </td>
                      <td className="py-2 px-2">
                        <span
                          data-audit-category={model.category}
                          className={`inline-flex px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold border whitespace-nowrap ${getOperationBadgeStyle(
                            model.category
                          )}`}
                        >
                          {model.operationLabel}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-slate-700 max-w-[190px]">
                        <p className="line-clamp-2 leading-snug break-words">
                          {model.summaryText}
                        </p>
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap">
                        {isClosure ? (
                          <span className="inline-flex items-center gap-1 text-slate-600 font-semibold">
                            {model.category === 'cierre' ? (
                              <Lock className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <LockOpen className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span>Registrado</span>
                          </span>
                        ) : item.Contabilizado ? (
                          <span
                            className={`inline-flex items-center gap-1 ${ADMIN_FIN_TONE.salesText} font-semibold`}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            <span>Contabilizado</span>
                          </span>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1 ${ADMIN_FIN_TONE.warningText} font-semibold`}
                          >
                            <Clock className="h-3.5 w-3.5 shrink-0" />
                            <span>Pendiente</span>
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1">
                          {(item.Anterior || item.Nuevo) && (
                            <button
                              type="button"
                              onClick={() => setDetailItemId(item.ID)}
                              className={`h-7 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 ${ADMIN_BTN_SECONDARY}`}
                              title="Ver detalle del cambio"
                            >
                              <Eye className="h-3.5 w-3.5 text-slate-600 shrink-0" />
                              <span>Detalle</span>
                            </button>
                          )}
                          {isClosure ? null : item.Contabilizado ? (
                            <span className="text-[10.5px] text-slate-400 font-medium pl-1">
                              {item.ActualizadoEn ? formatTimestampBO(item.ActualizadoEn) : 'Revisado'}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === item.ID}
                              onClick={() => setConfirmMarkItemId(item.ID)}
                              className={`h-7 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-55 shrink-0 whitespace-nowrap ${ADMIN_BTN_PRIMARY}`}
                            >
                              {busyId === item.ID && <Loader2 className="h-3 w-3 animate-spin" />}
                              <span>Confirmar contabilización</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Lista móvil limpia */}
          <div className="md:hidden divide-y divide-slate-100">
            {filteredItems.map(({ item, model, isClosure }) => (
              <div key={item.ID} className="p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="text-xs font-bold text-slate-900">
                      {model.moduleLabel}
                    </span>
                    <span
                      data-audit-category={model.category}
                      className={`inline-flex px-2 py-0.5 rounded-md text-[10.5px] font-semibold border ${getOperationBadgeStyle(
                        model.category
                      )}`}
                    >
                      {model.operationLabel}
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap shrink-0">
                    {model.periodLabel}
                  </span>
                </div>

                <p className="text-xs text-slate-700 leading-snug break-words">
                  {model.summaryText}
                </p>

                <p className="text-[11px] text-slate-400 tabular-nums">
                  {formatTimestampBO(item.Fecha)}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {isClosure ? (
                    <span className="text-[11px] font-semibold inline-flex items-center gap-1 text-slate-600">
                      {model.category === 'cierre' ? (
                        <Lock className="h-3.5 w-3.5" />
                      ) : (
                        <LockOpen className="h-3.5 w-3.5" />
                      )}
                      <span>Registrado</span>
                    </span>
                  ) : (
                    <span
                      className={`text-[11px] font-semibold inline-flex items-center gap-1 ${
                        item.Contabilizado ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.warningText
                      }`}
                    >
                      {item.Contabilizado ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Contabilizado</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>Pendiente</span>
                        </>
                      )}
                    </span>
                  )}
                  <div className="flex items-center gap-1.5">
                    {(item.Anterior || item.Nuevo) && (
                      <button
                        type="button"
                        onClick={() => setDetailItemId(item.ID)}
                        className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 ${ADMIN_BTN_SECONDARY}`}
                      >
                        <Eye className="h-3.5 w-3.5 text-slate-600" />
                        <span>Detalle</span>
                      </button>
                    )}
                    {!isClosure && !item.Contabilizado && (
                      <button
                        type="button"
                        disabled={busyId === item.ID}
                        onClick={() => setConfirmMarkItemId(item.ID)}
                        className={`h-8 px-3 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-55 ${ADMIN_BTN_PRIMARY}`}
                      >
                        {busyId === item.ID && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>Confirmar contabilización</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Ventana de detalle estructurado y comprensible (sin JSON crudo) */}
      {activeDetail && (() => {
        const { item, model, isClosure } = activeDetail;
        const showMovementsTable = model.isCxp && model.movements.length > 0;
        const singleAcreedorName =
          showMovementsTable && !model.hasMultipleAcreedores
            ? model.movements.find((m) => m.acreedorNombre !== '—')?.acreedorNombre
            : undefined;

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Detalle de ajuste al cierre"
          >
            <div className="w-full sm:max-w-2xl max-h-[88vh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
              {/* Encabezado del modal */}
              <div className="px-4 py-3 border-b border-slate-200 flex items-start justify-between gap-3 bg-white shrink-0">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      {model.moduleLabel}
                    </h3>
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold border ${getOperationBadgeStyle(
                        model.category
                      )}`}
                    >
                      {model.operationLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    Período: <span className="font-semibold text-slate-700">{model.periodLabel}</span> ·{' '}
                    {formatTimestampBO(item.Fecha)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailItemId(null)}
                  className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer shrink-0"
                  aria-label="Cerrar"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Cuerpo desplazable */}
              <div className="p-4 overflow-y-auto space-y-3.5 text-xs">
                {/* Resumen del efecto contable sobre el período cerrado */}
                {model.accountingEffectNote && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                        Efecto contable en el período cerrado
                      </p>
                      <p className="text-xs font-semibold text-slate-900 mt-0.5">
                        {model.accountingEffectNote}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-semibold ${
                        item.Contabilizado ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.warningText
                      }`}
                    >
                      {item.Contabilizado ? 'Contabilizado' : 'Pendiente de contabilizar'}
                    </span>
                  </div>
                )}

                {/* Resumen de importe anterior / nuevo / diferencia para modificaciones */}
                {model.category === 'modificacion' && model.amountChange && (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">
                        Importe anterior
                      </p>
                      <p className="text-xs sm:text-sm font-bold text-slate-800 tabular-nums mt-0.5">
                        {formatReceiptCurrency(
                          model.amountChange.importeAnterior,
                          model.amountChange.moneda
                        )}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">
                        Importe nuevo
                      </p>
                      <p className="text-xs sm:text-sm font-bold text-slate-950 tabular-nums mt-0.5">
                        {formatReceiptCurrency(
                          model.amountChange.importeNuevo,
                          model.amountChange.moneda
                        )}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">
                        Diferencia
                      </p>
                      <p
                        className={`text-xs sm:text-sm font-bold tabular-nums mt-0.5 ${
                          model.amountChange.diferencia > 0
                            ? 'text-[#1E40AF]'
                            : model.amountChange.diferencia < 0
                              ? 'text-[#15803D]'
                              : 'text-slate-600'
                        }`}
                      >
                        {model.amountChange.diferencia > 0 ? '+' : model.amountChange.diferencia < 0 ? '-' : ''}
                        {formatReceiptCurrency(
                          Math.abs(model.amountChange.diferencia),
                          model.amountChange.moneda
                        )}
                      </p>
                    </div>
                  </div>
                )}

                {/* Tabla de movimientos de Cuentas por pagar (importaciones históricas, lotes y movimientos) */}
                {showMovementsTable && (
                  <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                    <div className="px-3.5 py-2.5 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-800">
                          {model.category === 'importacion'
                            ? 'Movimientos importados'
                            : model.category === 'eliminacion'
                              ? 'Movimientos eliminados'
                              : 'Movimientos registrados'}
                        </span>
                        {singleAcreedorName && (
                          <span className="text-[11px] font-semibold text-slate-600">
                            · Cliente: <span className="text-slate-900">{singleAcreedorName}</span>
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                        {model.movements.length} movimiento{model.movements.length === 1 ? '' : 's'}
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-separate border-spacing-0 text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 bg-white text-slate-700">
                            <th className="py-2 px-3 font-bold whitespace-nowrap">Fecha</th>
                            {model.hasMultipleAcreedores && (
                              <th className="py-2 px-3 font-bold whitespace-nowrap">Cliente</th>
                            )}
                            <th className="py-2 px-3 font-bold">Detalle</th>
                            <th className="py-2 px-3 font-bold text-right whitespace-nowrap">
                              Préstamo
                            </th>
                            <th className="py-2 px-3 font-bold text-right whitespace-nowrap">
                              Devolución
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {model.movements.map((mov) => (
                            <tr key={mov.id} className="hover:bg-slate-50/60">
                              <td className="py-2 px-3 text-slate-700 tabular-nums whitespace-nowrap">
                                {mov.fechaLabel}
                              </td>
                              {model.hasMultipleAcreedores && (
                                <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">
                                  {mov.acreedorNombre}
                                </td>
                              )}
                              <td className="py-2 px-3 text-slate-800">
                                <span>{mov.detalle}</span>
                              </td>
                              <td className="py-2 px-3 text-right font-semibold tabular-nums whitespace-nowrap text-slate-900">
                                {mov.prestamo > 0
                                  ? formatReceiptCurrency(mov.prestamo, mov.moneda)
                                  : '—'}
                              </td>
                              <td className="py-2 px-3 text-right font-semibold tabular-nums whitespace-nowrap text-slate-900">
                                {mov.devolucion > 0
                                  ? formatReceiptCurrency(mov.devolucion, mov.moneda)
                                  : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        {model.currencyTotals.length > 0 && (
                          <tfoot>
                            {model.currencyTotals.map((ct) => (
                              <tr
                                key={ct.moneda}
                                className="border-t-2 border-slate-200 bg-slate-50/90 font-bold text-slate-950"
                              >
                                <td
                                  colSpan={model.hasMultipleAcreedores ? 3 : 2}
                                  className="py-2 px-3"
                                >
                                  Total{model.currencyTotals.length > 1 ? ` (${ct.moneda === 'USD' ? 'USD' : 'Bs'})` : ''}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                                  {ct.totalPrestamos > 0
                                    ? formatReceiptCurrency(ct.totalPrestamos, ct.moneda)
                                    : '—'}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                                  {ct.totalDevoluciones > 0
                                    ? formatReceiptCurrency(ct.totalDevoluciones, ct.moneda)
                                    : '—'}
                                </td>
                              </tr>
                            ))}
                          </tfoot>
                        )}
                      </table>
                    </div>
                  </div>
                )}

                {/* Tabla legible de campos (modificaciones o registros sin tabla de lote) */}
                {model.fieldRows.length > 0 &&
                  (!showMovementsTable || model.category === 'modificacion') && (
                    <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                      <div className="px-3.5 py-2 bg-slate-50/80 border-b border-slate-200 font-bold text-slate-800">
                        {model.category === 'modificacion'
                          ? 'Comparación de datos anteriores y nuevos'
                          : 'Detalle del registro'}
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-separate border-spacing-0 text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-white text-slate-600">
                              <th className="py-2 px-3 font-bold whitespace-nowrap">Campo</th>
                              {model.category === 'modificacion' ? (
                                <>
                                  <th className="py-2 px-3 font-bold">Anterior</th>
                                  <th className="py-2 px-3 font-bold">Nuevo</th>
                                </>
                              ) : (
                                <th className="py-2 px-3 font-bold">Valor</th>
                              )}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {model.fieldRows.map((row) => (
                              <tr
                                key={row.key}
                                className={
                                  model.category === 'modificacion' && row.changed
                                    ? 'bg-blue-50/35'
                                    : ''
                                }
                              >
                                <td className="py-2 px-3 font-medium text-slate-600 whitespace-nowrap">
                                  {row.label}
                                </td>
                                {model.category === 'modificacion' ? (
                                  <>
                                    <td className="py-2 px-3 text-slate-600 break-words">
                                      {row.anterior}
                                    </td>
                                    <td className="py-2 px-3 font-semibold text-slate-950 break-words">
                                      <span>{row.nuevo}</span>
                                      {row.diferencia && (
                                        <span className="ml-1.5 text-[11px] font-bold text-[#1E40AF] tabular-nums">
                                          ({row.diferencia})
                                        </span>
                                      )}
                                    </td>
                                  </>
                                ) : (
                                  <td className="py-2 px-3 font-semibold text-slate-950 break-words">
                                    {row.nuevo !== '—' ? row.nuevo : row.anterior}
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                {!showMovementsTable && model.fieldRows.length === 0 && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-slate-700 break-words">
                    {model.summaryText}
                  </div>
                )}
              </div>

              {/* Pie del modal */}
              <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-end gap-2 shrink-0">
                {!isClosure && !item.Contabilizado && (
                  <button
                    type="button"
                    disabled={busyId === item.ID}
                    onClick={() => setConfirmMarkItemId(item.ID)}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55 ${ADMIN_BTN_PRIMARY}`}
                  >
                    {busyId === item.ID && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Confirmar contabilización</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailItemId(null)}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${ADMIN_BTN_SECONDARY}`}
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Diálogo unificado de confirmación de contabilización */}
      <ConfirmDialog
        open={Boolean(confirmMarkItemId)}
        title="Confirmar contabilización"
        message="¿Confirmas que este ajuste ya fue registrado o revisado en tu contabilidad?"
        cancelLabel="Cancelar"
        confirmLabel="Confirmar"
        danger={false}
        loading={Boolean(confirmMarkItemId && busyId === confirmMarkItemId)}
        onCancel={() => {
          if (!busyId) setConfirmMarkItemId(null);
        }}
        onConfirm={() => void handleConfirmMark()}
      />
    </div>
  );
};
