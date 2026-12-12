import React, { useEffect, useState } from 'react';
import { AlertCircle, Eye, EyeOff, Loader2, Lock, X } from 'lucide-react';
import { formatPeriodEs } from '../../utils/cierreMensual';
import { useRegisterBackModal } from '../../hooks/useBackNavigation';
import { useAntiAutofillPassword } from '../../hooks/useAntiAutofillPassword';

interface ClosedMonthAuthModalProps {
  open: boolean;
  anio?: number;
  mes?: number;
  isCurrentMonthClosed?: boolean;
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
 * Modal unificado de contraseña administrativa para autorizar operaciones
 * en períodos cerrados o confirmar cierre/reapertura mensual.
 * Nunca guarda ni reutiliza la contraseña ingresada.
 */
export const ClosedMonthAuthModal: React.FC<ClosedMonthAuthModalProps> = ({
  open,
  anio,
  mes,
  isCurrentMonthClosed = false,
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
  const resolvedTitle = title || 'Mes cerrado';
  const resolvedDescription =
    description ||
    (isCurrentMonthClosed
      ? 'Este período está cerrado. Solicita autorización para continuar con el registro.'
      : 'Registra en el mes actual o solicita autorización para registrar en el mes cerrado.');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || submitting) return;
    const currentPass = password;
    await onConfirm(currentPass);
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-xs no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="closed-month-title"
    >
      <div className="w-full max-w-sm rounded-3xl bg-white border border-slate-200 shadow-2xl p-6 relative space-y-4">
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="absolute right-4 top-4 h-8 w-8 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer disabled:opacity-50 transition"
          aria-label="Cerrar"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="text-center space-y-3">
          <div className="h-12 w-12 rounded-full bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
            <Lock className="h-5 w-5" />
          </div>

          <div className="space-y-1.5">
            <h3 id="closed-month-title" className="text-base font-bold text-slate-900 leading-tight">
              {resolvedTitle}
            </h3>
            {subtitle && (
              <p className="text-xs font-medium text-slate-500 leading-snug">{subtitle}</p>
            )}
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {resolvedDescription}
            </p>
            {periodLabel && !title && (
              <p className="text-xs font-semibold text-slate-700 pt-0.5">
                Período: {periodLabel}
              </p>
            )}
          </div>
        </div>

        {actionSummary && (
          <div className="rounded-2xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs font-medium text-slate-800 break-words">
            {actionSummary}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5" autoComplete="off">
          <div>
            <label
              htmlFor="closed-month-auth-pin"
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
                className="w-full h-11 rounded-xl border border-slate-200 bg-white pl-3.5 pr-11 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#D20201]/20 focus:border-[#D20201] transition"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                disabled={submitting}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                aria-label={showPass ? 'Ocultar' : 'Mostrar'}
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span className="leading-snug">{error}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer disabled:opacity-55 transition"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || !password.trim()}
              className="h-11 rounded-xl bg-[#D20201] hover:bg-[#B80201] text-white text-sm font-semibold shadow-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 transition px-2.5"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  <span>Verificando...</span>
                </>
              ) : (
                <span className="truncate">{confirmLabel}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
