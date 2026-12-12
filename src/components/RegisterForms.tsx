import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Info,
  Loader2,
  Check,
} from 'lucide-react';
import {
  BackendOptions,
  GeneralSyncModule,
  RegisterFormType,
  WriteStatus,
} from '../types';
import {
  addBonus,
  addCashExpense,
  addExpired,
  addInventory,
  addPurchase,
  isAmbiguousWriteResponse,
} from '../api';
import { verifyGeneralWriteOutcome } from '../sync/syncService';
import { formatBs, formatNumber, parseInputNumber, translateAdminError } from '../utils/adminFormat';
import { getLocalTodayCalendarISO, parseCalendarDate } from '../utils/calendarDate';
import { GENERAL_MODULES_META, getModuleMetaByFormId } from '../utils/generalModules';
import { usePwaUpdateGuard } from '../utils/pwaUpdateGuard';
import { CustomSelect } from './CustomSelect';
import { WriteStatusNotice } from './WriteStatusNotice';

interface RegisterFormsProps {
  token: string;
  options: BackendOptions;
  onSuccessToast: (msg: string) => void;
  onErrorToast: (msg: string) => void;
  onSessionExpired: () => void;
  onDataChanged?: (module: GeneralSyncModule) => void;
}

const getTodayString = () => getLocalTodayCalendarISO();

const INPUT_BASE_CLASS =
  'w-full h-11 rounded-xl border border-slate-200 bg-slate-50/90 px-3.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition';

function sanitizeTypingNumeric(raw: string): string {
  // Permite escribir decimales normalmente, y si viene pegado con formato tipo "12,500.75" lo normaliza directo
  if (raw.includes(',') && raw.includes('.')) {
    const parsed = parseInputNumber(raw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return String(parsed);
    }
  }
  return raw.replace(/[^\d.,]/g, '');
}

function handleNumericPaste(
  e: React.ClipboardEvent<HTMLInputElement>,
  setter: React.Dispatch<React.SetStateAction<string>>
) {
  const pasted = e.clipboardData?.getData('text');
  if (!pasted) return;
  const parsed = parseInputNumber(pasted);
  if (Number.isFinite(parsed) && parsed >= 0) {
    e.preventDefault();
    setter(String(parsed));
  }
}

function normalizeOnBlur(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const parsed = parseInputNumber(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return trimmed;
  return String(parsed);
}

function toValidNumber(raw: string): number {
  if (!raw.trim()) return 0;
  const parsed = parseInputNumber(raw);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export const RegisterForms: React.FC<RegisterFormsProps> = ({
  token,
  options,
  onSuccessToast,
  onErrorToast,
  onSessionExpired,
  onDataChanged,
}) => {
  const [activeForm, setActiveForm] = useState<RegisterFormType | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [writeStatus, setWriteStatus] = useState<WriteStatus>('idle');
  const [writeMessage, setWriteMessage] = useState<string | null>(null);
  const [verifyingWrite, setVerifyingWrite] = useState(false);
  const pendingVerifyRef = useRef<(() => Promise<void>) | null>(null);
  const [lastSaved, setLastSaved] = useState<{ form: string; detail: string } | null>(null);

  // 1. Retiro de inventario
  const [invFecha, setInvFecha] = useState(getTodayString());
  const [invCantidad, setInvCantidad] = useState<string>('1');
  const [invProducto, setInvProducto] = useState('');
  const [invDetalle, setInvDetalle] = useState('');
  const [invPrecio, setInvPrecio] = useState<string>('');

  // 2. Efectivo y Banco
  const [cajaFecha, setCajaFecha] = useState(getTodayString());
  const [cajaProducto, setCajaProducto] = useState('');
  const [cajaDetalle, setCajaDetalle] = useState('');
  const [cajaPrecio, setCajaPrecio] = useState<string>('');

  // 3. Vencidos
  const [vencFecha, setVencFecha] = useState(getTodayString());
  const [vencCantidad, setVencCantidad] = useState<string>('1');
  const [vencProducto, setVencProducto] = useState('');
  const [vencPrecioCompra, setVencPrecioCompra] = useState<string>('');
  const [vencPrecioVenta, setVencPrecioVenta] = useState<string>('0');

  // 4. Compra y Construcción
  const [compraFecha, setCompraFecha] = useState(getTodayString());
  const [compraProducto, setCompraProducto] = useState('');
  const [compraDetalle, setCompraDetalle] = useState('');
  const [compraPrecio, setCompraPrecio] = useState<string>('');

  // 5. Bonificaciones
  const [bonFecha, setBonFecha] = useState(getTodayString());
  const [bonDetalle, setBonDetalle] = useState('');
  const [bonMonto, setBonMonto] = useState<string>('');

  // Evitar selección automática de Detalle; únicamente limpiar si una opción elegida dejó de existir
  useEffect(() => {
    if (invDetalle && options.inventario.length > 0 && !options.inventario.includes(invDetalle)) {
      setInvDetalle('');
    }
    if (cajaDetalle && options.caja.length > 0 && !options.caja.includes(cajaDetalle)) {
      setCajaDetalle('');
    }
    if (compraDetalle && options.compra.length > 0 && !options.compra.includes(compraDetalle)) {
      setCompraDetalle('');
    }
  }, [options, invDetalle, cajaDetalle, compraDetalle]);

  // Cálculos automáticos
  const invCantNum = toValidNumber(invCantidad);
  const invPrecioNum = toValidNumber(invPrecio);
  const invTotal =
    (Number.isFinite(invCantNum) ? invCantNum : 0) *
    (Number.isFinite(invPrecioNum) ? invPrecioNum : 0);

  const cajaPrecioNum = toValidNumber(cajaPrecio);
  const cajaTotal = Number.isFinite(cajaPrecioNum) ? cajaPrecioNum : 0;

  const vencCantNum = toValidNumber(vencCantidad);
  const vencCompraNum = toValidNumber(vencPrecioCompra);
  const vencVentaNum = toValidNumber(vencPrecioVenta);
  const vencPerdida =
    ((Number.isFinite(vencCompraNum) ? vencCompraNum : 0) -
      (Number.isFinite(vencVentaNum) ? vencVentaNum : 0)) *
    (Number.isFinite(vencCantNum) ? vencCantNum : 0);

  const compraPrecioNum = toValidNumber(compraPrecio);
  const compraTotal = Number.isFinite(compraPrecioNum) ? compraPrecioNum : 0;

  const bonMontoNum = toValidNumber(bonMonto);
  const bonTotal = Number.isFinite(bonMontoNum) ? bonMontoNum : 0;

  const isInvFormValid =
    Boolean(parseCalendarDate(invFecha)) &&
    invProducto.trim().length > 0 &&
    invDetalle.trim().length > 0 &&
    Number.isFinite(invCantNum) &&
    invCantNum > 0 &&
    Number.isFinite(invPrecioNum) &&
    invPrecioNum > 0;

  const isCajaFormValid =
    Boolean(parseCalendarDate(cajaFecha)) &&
    cajaProducto.trim().length > 0 &&
    cajaDetalle.trim().length > 0 &&
    Number.isFinite(cajaPrecioNum) &&
    cajaPrecioNum > 0;

  const isCompraFormValid =
    Boolean(parseCalendarDate(compraFecha)) &&
    compraProducto.trim().length > 0 &&
    compraDetalle.trim().length > 0 &&
    Number.isFinite(compraPrecioNum) &&
    compraPrecioNum > 0;

  const hasActiveFormWork =
    submitting ||
    verifyingWrite ||
    writeStatus === 'pending_confirmation' ||
    (activeForm === 'inventario' &&
      Boolean(invProducto.trim() || invDetalle.trim() || invPrecio.trim())) ||
    (activeForm === 'caja_banco' &&
      Boolean(cajaProducto.trim() || cajaDetalle.trim() || cajaPrecio.trim())) ||
    (activeForm === 'vencidos' && Boolean(vencProducto.trim() || vencPrecioCompra.trim())) ||
    (activeForm === 'compra' &&
      Boolean(compraProducto.trim() || compraDetalle.trim() || compraPrecio.trim())) ||
    (activeForm === 'bonificaciones' && Boolean(bonDetalle.trim() || bonMonto.trim()));

  usePwaUpdateGuard(
    'register-forms-dirty',
    hasActiveFormWork,
    'Tienes un registro en curso o sin guardar. Guarda o cancela antes de actualizar la aplicación.'
  );

  const handleOpenModule = (moduleId: RegisterFormType) => {
    setActiveForm(moduleId);
    setLastSaved(null);
    setWriteStatus('idle');
    setWriteMessage(null);
    pendingVerifyRef.current = null;
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const handleBackToSelector = () => {
    setActiveForm(null);
    setLastSaved(null);
    setWriteStatus('idle');
    setWriteMessage(null);
    pendingVerifyRef.current = null;
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const executeVerifiedAdd = async (params: {
    hoja: string;
    mod: GeneralSyncModule;
    expectedFechaISO: string;
    expectedProducto: string;
    expectedDetalle?: string;
    expectedMonto: number;
    formLabel: string;
    summary: string;
    successMessage: string;
    onSuccessReset: () => void;
    sendRequest: () => Promise<{ success: boolean; error?: string; timedOut?: boolean; ambiguousWrite?: boolean }>;
  }) => {
    if (submitting || verifyingWrite || writeStatus === 'pending_confirmation') return;

    setSubmitting(true);
    setLastSaved(null);
    setWriteStatus('saving');
    setWriteMessage(null);
    pendingVerifyRef.current = null;

    const handleConfirmedSuccess = (toastMsg: string) => {
      setWriteStatus('saved');
      setWriteMessage(null);
      pendingVerifyRef.current = null;
      onSuccessToast(toastMsg);
      setLastSaved({ form: params.formLabel, detail: params.summary });
      params.onSuccessReset();
      onDataChanged?.(params.mod);
    };

    const runVerification = async () => {
      setVerifyingWrite(true);
      try {
        const verification = await verifyGeneralWriteOutcome({
          token,
          hoja: params.hoja,
          mode: 'create',
          expectedFechaISO: params.expectedFechaISO,
          expectedProducto: params.expectedProducto,
          expectedDetalle: params.expectedDetalle,
          expectedMonto: params.expectedMonto,
        });
        if (verification.status === 'persisted') {
          handleConfirmedSuccess(`${params.successMessage} (confirmado correctamente).`);
          return;
        }
        if (verification.status === 'not_persisted') {
          setWriteStatus('error');
          setWriteMessage(
            'El registro no se guardó. Puede enviarlo nuevamente de forma segura.'
          );
          pendingVerifyRef.current = null;
          onErrorToast('El registro no se completó; puede intentarlo nuevamente.');
          return;
        }
        setWriteStatus('pending_confirmation');
        setWriteMessage(
          'Aún no se pudo confirmar con el servidor. Pulse «Verificar estado» antes de reenviar para evitar registros duplicados.'
        );
      } finally {
        setVerifyingWrite(false);
      }
    };

    try {
      const res = await params.sendRequest();
      if (res.success === true) {
        handleConfirmedSuccess(params.successMessage);
      } else if (isAmbiguousWriteResponse(res)) {
        setWriteStatus('pending_confirmation');
        setWriteMessage(
          'La respuesta tardó más de lo esperado. Verificando si ya se guardó el registro...'
        );
        pendingVerifyRef.current = runVerification;
        await runVerification();
      } else if (res.error?.includes('Sesión') || res.error?.includes('token')) {
        setWriteStatus('idle');
        onSessionExpired();
      } else {
        const msg = translateAdminError(res.error, 'No se pudo guardar el registro.');
        setWriteStatus('error');
        setWriteMessage(msg);
        onErrorToast(msg);
      }
    } catch (err: unknown) {
      const msg = translateAdminError(
        err instanceof Error ? err.message : null,
        'Error al guardar el registro.'
      );
      setWriteStatus('error');
      setWriteMessage(msg);
      onErrorToast(msg);
    } finally {
      setSubmitting(false);
    }
  };

  // Submit Handlers (exclusivamente modo CREAR)
  const handleInventorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || writeStatus === 'pending_confirmation') return;
    if (!parseCalendarDate(invFecha)) {
      onErrorToast('Ingrese una fecha calendario válida.');
      return;
    }
    if (!invProducto.trim()) {
      onErrorToast('Por favor ingrese el producto retirado.');
      return;
    }
    if (!invDetalle) {
      onErrorToast('Por favor seleccione un detalle.');
      return;
    }
    const cantidad = toValidNumber(invCantidad);
    if (!Number.isFinite(cantidad) || cantidad <= 0) {
      onErrorToast('Ingrese una cantidad retirada mayor a 0.');
      return;
    }
    const precio = toValidNumber(invPrecio);
    if (!Number.isFinite(precio) || precio <= 0) {
      onErrorToast('Ingrese un precio unitario válido.');
      return;
    }

    const total = Math.round(cantidad * precio * 100) / 100;
    const summary = `${invProducto.trim()} (${cantidad} u. × ${formatBs(precio)}) = ${formatBs(cantidad * precio)}`;
    await executeVerifiedAdd({
      hoja: 'Retiro de inventario',
      mod: 'retiro_inventario',
      expectedFechaISO: invFecha,
      expectedProducto: invProducto,
      expectedDetalle: invDetalle,
      expectedMonto: total,
      formLabel: 'Retiro de inventario',
      summary,
      successMessage: 'Retiro de inventario registrado correctamente.',
      onSuccessReset: () => {
        setInvProducto('');
        setInvDetalle('');
        setInvPrecio('');
        setInvCantidad('1');
      },
      sendRequest: () =>
        addInventory(token, {
          fecha: invFecha,
          producto: invProducto,
          detalle: invDetalle,
          cantidad,
          precio,
        }),
    });
  };

  const handleCajaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || writeStatus === 'pending_confirmation') return;
    if (!parseCalendarDate(cajaFecha)) {
      onErrorToast('Ingrese una fecha calendario válida.');
      return;
    }
    if (!cajaProducto.trim()) {
      onErrorToast('Por favor ingrese el producto o concepto.');
      return;
    }
    if (!cajaDetalle) {
      onErrorToast('Por favor seleccione un detalle.');
      return;
    }
    const precio = toValidNumber(cajaPrecio);
    if (!Number.isFinite(precio) || precio <= 0) {
      onErrorToast('Ingrese un monto válido.');
      return;
    }

    const summary = `${cajaProducto.trim()} — ${formatBs(precio)} (${cajaDetalle})`;
    await executeVerifiedAdd({
      hoja: 'Gastos de Caja y Banco',
      mod: 'gastos_caja_banco',
      expectedFechaISO: cajaFecha,
      expectedProducto: cajaProducto,
      expectedDetalle: cajaDetalle,
      expectedMonto: precio,
      formLabel: 'Efectivo y Banco',
      summary,
      successMessage: 'Gasto en Efectivo y Banco registrado correctamente.',
      onSuccessReset: () => {
        setCajaProducto('');
        setCajaDetalle('');
        setCajaPrecio('');
      },
      sendRequest: () =>
        addCashExpense(token, {
          fecha: cajaFecha,
          producto: cajaProducto,
          detalle: cajaDetalle,
          precio,
        }),
    });
  };

  const handleVencidosSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || writeStatus === 'pending_confirmation') return;
    if (!parseCalendarDate(vencFecha)) {
      onErrorToast('Ingrese una fecha calendario válida.');
      return;
    }
    if (!vencProducto.trim()) {
      onErrorToast('Por favor ingrese el producto vencido.');
      return;
    }

    const cant = toValidNumber(vencCantidad);
    if (!Number.isFinite(cant) || cant <= 0) {
      onErrorToast('La cantidad debe ser mayor a 0.');
      return;
    }

    const pCompra = toValidNumber(vencPrecioCompra);
    if (!Number.isFinite(pCompra) || pCompra <= 0) {
      onErrorToast('El precio de compra debe ser mayor a 0.');
      return;
    }

    const pVenta = vencPrecioVenta.trim() === '' ? 0 : toValidNumber(vencPrecioVenta);
    if (!Number.isFinite(pVenta) || pVenta < 0) {
      onErrorToast('El precio de venta no puede ser negativo.');
      return;
    }

    const perdida = Math.round((pCompra - pVenta) * cant * 100) / 100;
    const summary = `${vencProducto.trim()} (${cant} u.) — Pérdida: ${formatBs(perdida)}`;
    await executeVerifiedAdd({
      hoja: 'Vencidos',
      mod: 'vencidos',
      expectedFechaISO: vencFecha,
      expectedProducto: vencProducto,
      expectedMonto: perdida,
      formLabel: 'Vencidos',
      summary,
      successMessage: 'Producto vencido registrado correctamente.',
      onSuccessReset: () => {
        setVencProducto('');
        setVencCantidad('1');
        setVencPrecioCompra('');
        setVencPrecioVenta('0');
      },
      sendRequest: () =>
        addExpired(token, {
          fecha: vencFecha,
          producto: vencProducto,
          cantidad: cant,
          precioCompra: pCompra,
          precioVenta: pVenta,
        }),
    });
  };

  const handleCompraSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || writeStatus === 'pending_confirmation') return;
    if (!parseCalendarDate(compraFecha)) {
      onErrorToast('Ingrese una fecha calendario válida.');
      return;
    }
    if (!compraProducto.trim()) {
      onErrorToast('Por favor ingrese el producto o descripción.');
      return;
    }
    if (!compraDetalle) {
      onErrorToast('Por favor seleccione el detalle.');
      return;
    }
    const precio = toValidNumber(compraPrecio);
    if (!Number.isFinite(precio) || precio <= 0) {
      onErrorToast('Ingrese un monto válido.');
      return;
    }

    const summary = `${compraProducto.trim()} — ${formatBs(precio)} (${compraDetalle})`;
    await executeVerifiedAdd({
      hoja: 'Compra bienes y Construccion',
      mod: 'compra_bienes_construccion',
      expectedFechaISO: compraFecha,
      expectedProducto: compraProducto,
      expectedDetalle: compraDetalle,
      expectedMonto: precio,
      formLabel: 'Compra y Construcción',
      summary,
      successMessage: 'Compra y Construcción registrada correctamente.',
      onSuccessReset: () => {
        setCompraProducto('');
        setCompraDetalle('');
        setCompraPrecio('');
      },
      sendRequest: () =>
        addPurchase(token, {
          fecha: compraFecha,
          producto: compraProducto,
          detalle: compraDetalle,
          precio,
        }),
    });
  };

  const handleBonificacionesSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || writeStatus === 'pending_confirmation') return;
    if (!parseCalendarDate(bonFecha)) {
      onErrorToast('Ingrese una fecha calendario válida.');
      return;
    }
    if (!bonDetalle.trim()) {
      onErrorToast('Por favor ingrese la descripción de la bonificación.');
      return;
    }
    const monto = toValidNumber(bonMonto);
    if (!Number.isFinite(monto) || monto <= 0) {
      onErrorToast('Ingrese un monto válido.');
      return;
    }

    const summary = `${bonDetalle.trim()} — ${formatBs(monto)}`;
    await executeVerifiedAdd({
      hoja: 'Bonificaciones',
      mod: 'bonificaciones',
      expectedFechaISO: bonFecha,
      expectedProducto: bonDetalle,
      expectedMonto: monto,
      formLabel: 'Bonificaciones',
      summary,
      successMessage: 'Bonificación registrada correctamente.',
      onSuccessReset: () => {
        setBonDetalle('');
        setBonMonto('');
      },
      sendRequest: () =>
        addBonus(token, {
          fecha: bonFecha,
          detalle: bonDetalle,
          monto,
        }),
    });
  };

  // PANTALLA INICIAL: SELECTOR DE MÓDULOS SIN TARJETA EXTERIOR NI DESCRIPCIONES
  if (!activeForm) {
    return (
      <div className="max-w-3xl mx-auto px-3.5 sm:px-6 py-4 sm:py-7 space-y-4">
        <div className="px-0.5">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Registrar gasto
          </h1>
        </div>

        <div
          className="grid grid-cols-2 lg:grid-cols-6 gap-2.5 sm:gap-3.5"
          role="list"
          aria-label="Módulos de registro"
        >
          {GENERAL_MODULES_META.map((mod, index) => {
            const Icon = mod.icon;
            const spanClass =
              index < 3
                ? 'lg:col-span-2'
                : index === 3
                  ? 'lg:col-span-3'
                  : 'col-span-2 lg:col-span-3';

            return (
              <button
                key={mod.formId}
                id={`form-btn-${mod.formId}`}
                type="button"
                onClick={() => handleOpenModule(mod.formId)}
                className={`group bg-white hover:bg-slate-50/90 active:scale-[0.99] border border-slate-200/90 hover:border-slate-300 rounded-2xl p-3.5 sm:p-4 shadow-2xs text-left transition flex items-center gap-3 min-h-[76px] sm:min-h-[82px] cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/30 ${spanClass}`}
              >
                <div
                  className={`h-10 w-10 sm:h-11 sm:w-11 rounded-xl flex items-center justify-center shrink-0 ${mod.iconContainerClass}`}
                >
                  <Icon className="h-5 w-5" />
                </div>

                <span className="flex-1 min-w-0 text-xs sm:text-sm font-semibold text-slate-900 leading-snug">
                  {mod.label}
                </span>

                <ChevronRight className="h-4 w-4 text-slate-300 group-hover:text-slate-500 shrink-0 transition-colors hidden sm:block" />
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // PANTALLA INDEPENDIENTE DEL FORMULARIO SELECCIONADO
  const selectedMeta = getModuleMetaByFormId(activeForm);
  const SelectedIcon = selectedMeta.icon;

  return (
    <div className="max-w-2xl mx-auto px-3.5 sm:px-6 py-3 sm:py-6 space-y-3.5">
      {/* Cabecera independiente con botón volver */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleBackToSelector}
          className="h-10 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-700 text-xs sm:text-sm font-semibold shadow-2xs flex items-center gap-1.5 shrink-0 transition cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Volver</span>
        </button>

        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${selectedMeta.iconContainerClass}`}
          >
            <SelectedIcon className="h-4 w-4" />
          </div>
          <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
            {selectedMeta.label}
          </h1>
        </div>
      </div>

      {/* Estado de escritura / confirmación pendiente */}
      {writeStatus !== 'idle' && writeStatus !== 'saved' && (
        <WriteStatusNotice
          status={writeStatus}
          message={writeMessage}
          verifying={verifyingWrite}
          onVerify={
            pendingVerifyRef.current ? () => void pendingVerifyRef.current?.() : undefined
          }
        />
      )}

      {/* Confirmación compacta del último registro */}
      {lastSaved && (
        <div className="px-3.5 py-2.5 rounded-xl bg-[#EAF5EE] border border-[#CFE8D7] text-[#21633E] flex items-center gap-2.5 text-xs sm:text-sm">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span className="font-medium truncate">
            <strong className="font-semibold">Registrado:</strong> {lastSaved.detail}
          </span>
        </div>
      )}

      {/* Tarjeta única del formulario */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 sm:p-6">
        {/* 1. RETIRO DE INVENTARIO */}
        {activeForm === 'inventario' && (
          <form onSubmit={handleInventorySubmit} className="space-y-4">
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2 text-xs text-slate-600 flex items-center gap-2">
              <Info className="h-4 w-4 text-emerald-700 shrink-0" />
              <span>
                Registra salidas o consumos internos de mercadería (no modifica el stock de inventario).
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  <span>Fecha</span>
                </label>
                <input
                  type="date"
                  value={invFecha}
                  onChange={(e) => setInvFecha(e.target.value)}
                  required
                  className={INPUT_BASE_CLASS}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Cantidad retirada
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={invCantidad}
                  onChange={(e) => setInvCantidad(sanitizeTypingNumeric(e.target.value))}
                  onPaste={(e) => handleNumericPaste(e, setInvCantidad)}
                  onBlur={() => setInvCantidad((v) => normalizeOnBlur(v) || '1')}
                  placeholder="1"
                  required
                  className={`${INPUT_BASE_CLASS} tabular-nums`}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Producto retirado
              </label>
              <input
                type="text"
                value={invProducto}
                onChange={(e) => setInvProducto(e.target.value)}
                placeholder="Ej. Detergente, Marcador, Cuaderno..."
                required
                className={INPUT_BASE_CLASS}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Detalle
                </label>
                <CustomSelect
                  value={invDetalle}
                  onChange={setInvDetalle}
                  options={options.inventario}
                  placeholder="Seleccionar detalle..."
                  size="lg"
                  ariaLabel="Detalle"
                  sheetTitle="Seleccionar detalle"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Precio unitario
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">
                    Bs
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={invPrecio}
                    onChange={(e) => setInvPrecio(sanitizeTypingNumeric(e.target.value))}
                    onPaste={(e) => handleNumericPaste(e, setInvPrecio)}
                    onBlur={() => setInvPrecio((v) => normalizeOnBlur(v))}
                    placeholder="0.00"
                    required
                    className={`${INPUT_BASE_CLASS} pl-9 font-semibold tabular-nums`}
                  />
                </div>
              </div>
            </div>

            {/* Bloque neutro de total automático */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-semibold text-slate-700 block">
                  Total del retiro
                </span>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {Number.isFinite(invCantNum) ? invCantNum : 0} × {formatBs(Number.isFinite(invPrecioNum) ? invPrecioNum : 0)}
                </span>
              </div>
              <span className="text-lg font-bold text-slate-900 tabular-nums whitespace-nowrap">
                {formatBs(invTotal)}
              </span>
            </div>

            <button
              id="submit-retiro-btn"
              type="submit"
              disabled={submitting || verifyingWrite || writeStatus === 'pending_confirmation' || !isInvFormValid}
              className="w-full h-12 rounded-xl bg-[#E5F5EC] hover:bg-[#D5EEDF] active:bg-[#C6E8D4] border border-[#92CEAC] text-[#1B5E39] font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation disabled:opacity-55 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Registrando...</span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  <span>Registrar retiro</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* 2. EFECTIVO Y BANCO */}
        {activeForm === 'caja_banco' && (
          <form onSubmit={handleCajaSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  <span>Fecha</span>
                </label>
                <input
                  type="date"
                  value={cajaFecha}
                  onChange={(e) => setCajaFecha(e.target.value)}
                  required
                  className={INPUT_BASE_CLASS}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Detalle
                </label>
                <CustomSelect
                  value={cajaDetalle}
                  onChange={setCajaDetalle}
                  options={options.caja}
                  placeholder="Seleccionar detalle..."
                  size="lg"
                  ariaLabel="Detalle"
                  sheetTitle="Seleccionar detalle"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Producto / Concepto
              </label>
              <input
                type="text"
                value={cajaProducto}
                onChange={(e) => setCajaProducto(e.target.value)}
                placeholder="Ej. Pago de luz, Flete de mercadería..."
                required
                className={INPUT_BASE_CLASS}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Monto
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">
                  Bs
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={cajaPrecio}
                  onChange={(e) => setCajaPrecio(sanitizeTypingNumeric(e.target.value))}
                  onPaste={(e) => handleNumericPaste(e, setCajaPrecio)}
                  onBlur={() => setCajaPrecio((v) => normalizeOnBlur(v))}
                  placeholder="0.00"
                  required
                  className={`${INPUT_BASE_CLASS} pl-9 font-semibold tabular-nums`}
                />
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-700">Total del gasto</span>
              <span className="text-lg font-bold text-slate-900 tabular-nums whitespace-nowrap">
                {formatBs(cajaTotal)}
              </span>
            </div>

            <button
              id="submit-caja-btn"
              type="submit"
              disabled={submitting || verifyingWrite || writeStatus === 'pending_confirmation' || !isCajaFormValid}
              className="w-full h-12 rounded-xl bg-[#E5F5EC] hover:bg-[#D5EEDF] active:bg-[#C6E8D4] border border-[#92CEAC] text-[#1B5E39] font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation disabled:opacity-55 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Registrando...</span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  <span>Registrar gasto</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* 3. VENCIDOS */}
        {activeForm === 'vencidos' && (
          <form onSubmit={handleVencidosSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  <span>Fecha</span>
                </label>
                <input
                  type="date"
                  value={vencFecha}
                  onChange={(e) => setVencFecha(e.target.value)}
                  required
                  className={INPUT_BASE_CLASS}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Cantidad
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={vencCantidad}
                  onChange={(e) => setVencCantidad(sanitizeTypingNumeric(e.target.value))}
                  onPaste={(e) => handleNumericPaste(e, setVencCantidad)}
                  onBlur={() => setVencCantidad((v) => normalizeOnBlur(v) || '1')}
                  placeholder="Ej. 0.5, 1, 1.5"
                  required
                  className={`${INPUT_BASE_CLASS} tabular-nums`}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Producto
              </label>
              <input
                type="text"
                value={vencProducto}
                onChange={(e) => setVencProducto(e.target.value)}
                placeholder="Ej. Leche 1L, Galletas, Tomate..."
                required
                className={INPUT_BASE_CLASS}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Precio de compra
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">
                    Bs
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={vencPrecioCompra}
                    onChange={(e) => setVencPrecioCompra(sanitizeTypingNumeric(e.target.value))}
                    onPaste={(e) => handleNumericPaste(e, setVencPrecioCompra)}
                    onBlur={() => setVencPrecioCompra((v) => normalizeOnBlur(v))}
                    placeholder="0.00"
                    required
                    className={`${INPUT_BASE_CLASS} pl-9 font-semibold tabular-nums`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Precio de venta
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">
                    Bs
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={vencPrecioVenta}
                    onChange={(e) => setVencPrecioVenta(sanitizeTypingNumeric(e.target.value))}
                    onPaste={(e) => handleNumericPaste(e, setVencPrecioVenta)}
                    onBlur={() => setVencPrecioVenta((v) => normalizeOnBlur(v) || '0')}
                    placeholder="0.00"
                    className={`${INPUT_BASE_CLASS} pl-9 font-semibold tabular-nums`}
                  />
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-semibold text-slate-700 block">
                  Pérdida calculada
                </span>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  ({formatNumber(Number.isFinite(vencCompraNum) ? vencCompraNum : 0)} −{' '}
                  {formatNumber(Number.isFinite(vencVentaNum) ? vencVentaNum : 0)}) ×{' '}
                  {Number.isFinite(vencCantNum) ? vencCantNum : 0}
                </span>
              </div>
              <span className="text-lg font-bold text-slate-900 tabular-nums whitespace-nowrap">
                {formatBs(vencPerdida)}
              </span>
            </div>

            <button
              id="submit-vencidos-btn"
              type="submit"
              disabled={submitting || verifyingWrite || writeStatus === 'pending_confirmation'}
              className="w-full h-12 rounded-xl bg-[#E5F5EC] hover:bg-[#D5EEDF] active:bg-[#C6E8D4] border border-[#92CEAC] text-[#1B5E39] font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Registrando...</span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  <span>Registrar vencido</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* 4. COMPRA Y CONSTRUCCIÓN */}
        {activeForm === 'compra' && (
          <form onSubmit={handleCompraSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  <span>Fecha</span>
                </label>
                <input
                  type="date"
                  value={compraFecha}
                  onChange={(e) => setCompraFecha(e.target.value)}
                  required
                  className={INPUT_BASE_CLASS}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Detalle
                </label>
                <CustomSelect
                  value={compraDetalle}
                  onChange={setCompraDetalle}
                  options={options.compra}
                  placeholder="Seleccionar detalle..."
                  size="lg"
                  ariaLabel="Detalle"
                  sheetTitle="Seleccionar detalle"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Producto / Descripción
              </label>
              <input
                type="text"
                value={compraProducto}
                onChange={(e) => setCompraProducto(e.target.value)}
                placeholder="Ej. Cemento, Estantería metálica..."
                required
                className={INPUT_BASE_CLASS}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Monto / Inversión
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">
                  Bs
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={compraPrecio}
                  onChange={(e) => setCompraPrecio(sanitizeTypingNumeric(e.target.value))}
                  onPaste={(e) => handleNumericPaste(e, setCompraPrecio)}
                  onBlur={() => setCompraPrecio((v) => normalizeOnBlur(v))}
                  placeholder="0.00"
                  required
                  className={`${INPUT_BASE_CLASS} pl-9 font-semibold tabular-nums`}
                />
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-700">Total de la inversión</span>
              <span className="text-lg font-bold text-slate-900 tabular-nums whitespace-nowrap">
                {formatBs(compraTotal)}
              </span>
            </div>

            <button
              id="submit-compra-btn"
              type="submit"
              disabled={submitting || verifyingWrite || writeStatus === 'pending_confirmation' || !isCompraFormValid}
              className="w-full h-12 rounded-xl bg-[#E5F5EC] hover:bg-[#D5EEDF] active:bg-[#C6E8D4] border border-[#92CEAC] text-[#1B5E39] font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation disabled:opacity-55 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Registrando...</span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  <span>Registrar compra</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* 5. BONIFICACIONES */}
        {activeForm === 'bonificaciones' && (
          <form onSubmit={handleBonificacionesSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                <span>Fecha</span>
              </label>
              <input
                type="date"
                value={bonFecha}
                onChange={(e) => setBonFecha(e.target.value)}
                required
                className={INPUT_BASE_CLASS}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Descripción
              </label>
              <input
                type="text"
                value={bonDetalle}
                onChange={(e) => setBonDetalle(e.target.value)}
                placeholder="Ej. Bonificación por metas, Descuento proveedor..."
                required
                className={INPUT_BASE_CLASS}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Monto
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">
                  Bs
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={bonMonto}
                  onChange={(e) => setBonMonto(sanitizeTypingNumeric(e.target.value))}
                  onPaste={(e) => handleNumericPaste(e, setBonMonto)}
                  onBlur={() => setBonMonto((v) => normalizeOnBlur(v))}
                  placeholder="0.00"
                  required
                  className={`${INPUT_BASE_CLASS} pl-9 font-semibold tabular-nums`}
                />
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-700">Total de bonificación</span>
              <span className="text-lg font-bold text-slate-900 tabular-nums whitespace-nowrap">
                {formatBs(bonTotal)}
              </span>
            </div>

            <button
              id="submit-bon-btn"
              type="submit"
              disabled={submitting || verifyingWrite || writeStatus === 'pending_confirmation'}
              className="w-full h-12 rounded-xl bg-[#E5F5EC] hover:bg-[#D5EEDF] active:bg-[#C6E8D4] border border-[#92CEAC] text-[#1B5E39] font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Registrando...</span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  <span>Registrar bonificación</span>
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
