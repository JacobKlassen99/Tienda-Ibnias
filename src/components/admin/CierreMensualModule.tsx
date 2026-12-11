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
  CierreEstado,
  CierreMensual,
  HistorialPostCierreItem,
} from '../../types';
import { MONTH_NAMES_ES } from '../../utils/adminFormat';
import {
  formatPeriodEs,
  parseAuditJson,
  summarizeAuditPayload,
} from '../../utils/cierreMensual';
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
            ? `${formatPeriodEs(selectedYear, selectedMonth)} está cerrado en Google Sheets. Toda modificación posterior exigirá contraseña administrativa y quedará registrada en el historial.`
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
            ? 'Al cerrar este período en Google Sheets, cualquier registro, edición o eliminación posterior exigirá contraseña administrativa y quedará auditado.'
            : 'Al reabrir este período en Google Sheets, volverán a permitirse operaciones normales sin bloqueo de cierre.'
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
  onRefresh?: () => Promise<void>;
  onMarkContabilizado: (id: string) => Promise<void>;
}

export const HistorialPostCierreModule: React.FC<HistorialPostCierreModuleProps> = ({
  items,
  loading = false,
  onRefresh,
  onMarkContabilizado,
}) => {
  const [filterEstado, setFilterEstado] = useState<'todos' | 'pendientes' | 'contabilizados'>(
    'todos'
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detailItem, setDetailItem] = useState<HistorialPostCierreItem | null>(null);

  useRegisterBackModal(Boolean(detailItem), () => setDetailItem(null));

  const filteredItems = useMemo(() => {
    return items.filter((it) => {
      if (filterEstado === 'pendientes') return !it.Contabilizado;
      if (filterEstado === 'contabilizados') return it.Contabilizado;
      return true;
    });
  }, [items, filterEstado]);

  const pendingCount = useMemo(() => items.filter((i) => !i.Contabilizado).length, [items]);

  const handleMark = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    try {
      await onMarkContabilizado(id);
    } finally {
      setBusyId(null);
    }
  };

  const renderOperationBadgeClass = (op: string) => {
    const upper = op.toUpperCase();
    if (upper.includes('ELIMIN') || upper.includes('ANUL') || upper.includes('DELETE')) {
      return 'border-rose-200 bg-rose-50 text-[#B91C1C]';
    }
    if (upper.includes('EDIT') || upper.includes('UPDATE') || upper.includes('MODIF')) {
      return 'border-blue-200 bg-blue-50 text-[#1E40AF]';
    }
    return 'border-slate-200 bg-slate-50 text-slate-700';
  };

  return (
    <div className="space-y-3">
      <AdminStickyScreenHeader
        title="Historial posterior al cierre"
        subtitle={`${pendingCount} pendiente${pendingCount === 1 ? '' : 's'} de contabilizar`}
        rightActions={
          onRefresh ? (
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={loading}
              title="Actualizar historial"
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
            Modificaciones posteriores al cierre
          </span>
          <span
            className={`text-xs font-semibold tabular-nums ${
              pendingCount > 0 ? ADMIN_FIN_TONE.warningText : ADMIN_FIN_TONE.zeroText
            }`}
          >
            ({pendingCount} pendientes)
          </span>
          {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E40AF]" />}
        </div>

        <div className="flex items-center gap-2">
          <CustomSelect
            value={filterEstado}
            onChange={(v) => setFilterEstado(v as 'todos' | 'pendientes' | 'contabilizados')}
            ariaLabel="Filtrar estado"
            size="sm"
            className="min-w-[160px]"
            options={[
              { value: 'todos', label: `Todos (${items.length})` },
              { value: 'pendientes', label: `Pendientes (${pendingCount})` },
              { value: 'contabilizados', label: `Contabilizados (${items.length - pendingCount})` },
            ]}
          />
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <div className={`${ADMIN_CARD_CLASS} py-12 px-4 text-center`}>
          <ClipboardCheck className="h-8 w-8 text-slate-300 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-slate-700">
            Sin modificaciones posteriores al cierre
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            Las operaciones autorizadas en períodos cerrados se registran automáticamente en Google Sheets.
          </p>
        </div>
      ) : (
        <div className={`${ADMIN_CARD_CLASS} overflow-x-clip`}>
          {/* Desktop table */}
          <div className="hidden md:block overflow-x-clip">
            <table className="w-full text-left border-separate border-spacing-0 text-xs">
              <thead>
                <tr className={ADMIN_STICKY_THEAD_ROW_CLASS}>
                  <th className={`py-2.5 px-3 whitespace-nowrap ${ADMIN_STICKY_TH_CLASS}`}>Fecha</th>
                  <th className={`py-2.5 px-3 whitespace-nowrap ${ADMIN_STICKY_TH_CLASS}`}>Periodo</th>
                  <th className={`py-2.5 px-3 whitespace-nowrap ${ADMIN_STICKY_TH_CLASS}`}>Módulo</th>
                  <th className={`py-2.5 px-3 whitespace-nowrap ${ADMIN_STICKY_TH_CLASS}`}>Operación</th>
                  <th className={`py-2.5 px-3 ${ADMIN_STICKY_TH_CLASS}`}>Cambio</th>
                  <th className={`py-2.5 px-3 whitespace-nowrap ${ADMIN_STICKY_TH_CLASS}`}>Estado</th>
                  <th className={`py-2.5 px-4 text-right whitespace-nowrap ${ADMIN_STICKY_TH_CLASS}`}>
                    Acción
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map((item) => {
                  const summary =
                    summarizeAuditPayload(item.Nuevo) !== '—'
                      ? summarizeAuditPayload(item.Nuevo)
                      : summarizeAuditPayload(item.Anterior);
                  const periodLabel =
                    item.Anio && item.Mes
                      ? formatPeriodEs(item.Anio, item.Mes)
                      : item.Periodo || '—';

                  return (
                    <tr key={item.ID} className="hover:bg-slate-50/75 transition">
                      <td className="py-2.5 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                        {formatTimestampBO(item.Fecha)}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-800 whitespace-nowrap">
                        {periodLabel}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-800 whitespace-nowrap">
                        {item.Modulo}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold border ${renderOperationBadgeClass(
                            item.Operacion
                          )}`}
                        >
                          {item.Operacion}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 max-w-[240px]">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate">{summary}</span>
                          {(item.Anterior || item.Nuevo) && (
                            <button
                              type="button"
                              onClick={() => setDetailItem(item)}
                              className="h-6 w-6 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center shrink-0 cursor-pointer"
                              title="Ver detalle anterior / nuevo"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {item.Contabilizado ? (
                          <span className={`inline-flex items-center gap-1 ${ADMIN_FIN_TONE.salesText} font-semibold`}>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Contabilizado</span>
                          </span>
                        ) : (
                          <span className={`inline-flex items-center gap-1 ${ADMIN_FIN_TONE.warningText} font-semibold`}>
                            <Clock className="h-3.5 w-3.5" />
                            <span>Pendiente</span>
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {item.Contabilizado ? (
                          <span className="text-[11px] text-slate-400 font-medium">
                            {item.ActualizadoEn ? formatTimestampBO(item.ActualizadoEn) : 'Revisado'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === item.ID}
                            onClick={() => void handleMark(item.ID)}
                            className={`h-8 px-3 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55 ${ADMIN_BTN_PRIMARY}`}
                          >
                            {busyId === item.ID && <Loader2 className="h-3 w-3 animate-spin" />}
                            <span>Marcar contabilizado</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile list */}
          <div className="md:hidden divide-y divide-slate-100">
            {filteredItems.map((item) => {
              const summary =
                summarizeAuditPayload(item.Nuevo) !== '—'
                  ? summarizeAuditPayload(item.Nuevo)
                  : summarizeAuditPayload(item.Anterior);
              const periodLabel =
                item.Anio && item.Mes
                  ? formatPeriodEs(item.Anio, item.Mes)
                  : item.Periodo || '—';

              return (
                <div key={item.ID} className="p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-slate-800">
                      {item.Modulo} · {item.Operacion}
                    </span>
                    <span className="text-slate-500 tabular-nums">{periodLabel}</span>
                  </div>
                  <p className="text-xs font-medium text-slate-800 break-words">{summary}</p>
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    {formatTimestampBO(item.Fecha)}
                  </p>
                  <div className="flex items-center justify-between gap-2 pt-1">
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
                    <div className="flex items-center gap-1.5">
                      {(item.Anterior || item.Nuevo) && (
                        <button
                          type="button"
                          onClick={() => setDetailItem(item)}
                          className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold ${ADMIN_BTN_SECONDARY}`}
                        >
                          Detalle
                        </button>
                      )}
                      {!item.Contabilizado && (
                        <button
                          type="button"
                          disabled={busyId === item.ID}
                          onClick={() => void handleMark(item.ID)}
                          className={`h-8 px-3 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-55 ${ADMIN_BTN_PRIMARY}`}
                        >
                          {busyId === item.ID && <Loader2 className="h-3 w-3 animate-spin" />}
                          <span>Contabilizar</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal de detalle Anterior / Nuevo (JSON parseado) */}
      {detailItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-lg max-h-[85vh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {detailItem.Modulo} · {detailItem.Operacion}
                </h3>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {detailItem.Periodo} · {formatTimestampBO(detailItem.Fecha)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-3 text-xs">
              {[
                { label: 'Datos anteriores', raw: detailItem.Anterior },
                { label: 'Datos nuevos', raw: detailItem.Nuevo },
              ].map(({ label, raw }) => {
                const parsed = parseAuditJson(raw);
                return (
                  <div
                    key={label}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5"
                  >
                    <p className="font-bold text-slate-700">{label}</p>
                    {!raw ? (
                      <p className="text-slate-400">Sin datos</p>
                    ) : parsed ? (
                      <div className="divide-y divide-slate-200/70">
                        {Object.entries(parsed).map(([k, v]) => (
                          <div key={k} className="py-1 flex items-start justify-between gap-3">
                            <span className="text-slate-500 font-medium">{k}</span>
                            <span className="text-slate-900 font-semibold text-right break-all">
                              {v === null || v === undefined
                                ? '—'
                                : typeof v === 'object'
                                  ? JSON.stringify(v)
                                  : String(v)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-slate-800 break-words whitespace-pre-wrap">{raw}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
