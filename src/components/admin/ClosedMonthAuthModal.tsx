import React, { useEffect, useState } from 'react';
import { AlertTriangle, Eye, EyeOff, Loader2, Lock, X } from 'lucide-react';
import { formatPeriodEs } from '../../utils/cierreMensual';
import { useRegisterBackModal } from '../../hooks/useBackNavigation';
import { useAntiAutofillPassword } from '../../hooks/useAntiAutofillPassword';

interface ClosedMonthAuthModalProps {
  open: boolean;
  anio?: number;
  mes?: number;
  title?: string;
  subtitle?: string;
  description?: string;
  actionSummary?: string;
  confirmLabel?: string;
  submitting: boolean;
  error: string | null;
  onConfirm: (password: string) => Promise<void> | void;
  onCancel: () => void;
}

/**
 * Modal de contraseña administrativa para:
 * - Autorización excepcional ante respuesta MES_CERRADO del backend
 * - Confirmación de cierre / reapertura mensual (admin.cierres.estado)
 * Nunca guarda ni reutiliza la contraseña ingresada.
 */
export const ClosedMonthAuthModal: React.FC<ClosedMonthAuthModalProps> = ({
  open,
  anio,
  mes,
  title,
  subtitle,
  description,
  actionSummary,
  confirmLabel = 'Autorizar y continuar',
  submitting,
  error,
  onConfirm,
  onCancel,
}) => {
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  useRegisterBackModal(open, onCancel, !submitting);

  const {
    inputRef: passwordInputRef,
    markUserInteraction,
    antiAutofillProps,
  } = useAntiAutofillPassword({
    value: password,
    onResetEmpty: () => setPassword(''),
    activeKey: open,
    disabled: submitting,
  });

  useEffect(() => {
    setPassword('');
    setShowPass(false);
  }, [open]);

  if (!open) return null;

  const hasPeriod = Boolean(anio && mes && mes >= 1 && mes <= 12);
  const periodLabel = hasPeriod ? formatPeriodEs(anio!, mes!) : null;
  const resolvedTitle =
    title || (periodLabel ? `Mes cerrado: ${periodLabel}` : 'Mes cerrado');
  const resolvedSubtitle = subtitle || 'Autorización excepcional requerida';
  const resolvedDescription =
    description ||
    (periodLabel
      ? `El período ${periodLabel} está cerrado en Google Sheets. Ingrese la contraseña de administrador para autorizar únicamente esta operación.`
      : 'El período afectado se encuentra cerrado en Google Sheets. Ingrese la contraseña de administrador para autorizar únicamente esta operación.');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || submitting) return;
    const currentPass = password;
    await onConfirm(currentPass);
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="closed-month-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="closed-month-title"
                className="text-base font-bold text-slate-900 leading-tight"
              >
                {resolvedTitle}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                {resolvedSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-xl bg-amber-50/90 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
          {resolvedDescription}
        </div>

        {actionSummary && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 break-words">
            {actionSummary}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5" autoComplete="off">
          <div>
            <label
              htmlFor="closed-month-password-input"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Contraseña de administrador
            </label>
            <div className="relative">
              <input
                ref={passwordInputRef}
                id="closed-month-auth-pin"
                name="ibnias_closed_month_auth"
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  markUserInteraction();
                  setPassword(e.target.value);
                }}
                placeholder="Ingrese la contraseña"
                {...antiAutofillProps}
                autoFocus
                required
                className="w-full h-11 rounded-xl border border-slate-200 bg-white pl-3.5 pr-11 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                disabled={submitting}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 flex items-center justify-center cursor-pointer"
                aria-label={showPass ? 'Ocultar' : 'Mostrar'}
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer disabled:opacity-55"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || !password.trim()}
              className="h-11 rounded-xl bg-[#1E40AF] hover:bg-[#1D4ED8] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Verificando...</span>
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" />
                  <span>{confirmLabel}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
