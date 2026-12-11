import React, { useEffect, useState } from 'react';
import { Lock, Eye, EyeOff, Loader2, AlertCircle, X } from 'lucide-react';
import { RecordOperation } from '../types';
import { useRegisterBackModal } from '../hooks/useBackNavigation';
import { useAntiAutofillPassword } from '../hooks/useAntiAutofillPassword';

interface IdentityConfirmModalProps {
  open: boolean;
  operation: RecordOperation;
  itemSummary?: string;
  submitting: boolean;
  error: string | null;
  onConfirm: (password: string) => Promise<void> | void;
  onCancel: () => void;
}

export const IdentityConfirmModal: React.FC<IdentityConfirmModalProps> = ({
  open,
  operation,
  itemSummary,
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

  const isDelete = operation === 'deleteRecord';
  const description = isDelete
    ? 'Para eliminar este registro, ingrese su contraseña de acceso.'
    : 'Para editar este registro, ingrese su contraseña de acceso.';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || submitting) return;
    await onConfirm(password);
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="identity-confirm-title"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200/90 shadow-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-slate-100 border border-slate-200/80 text-slate-700 flex items-center justify-center shrink-0">
              <Lock className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="identity-confirm-title"
                className="text-base font-bold text-slate-900 leading-tight"
              >
                Confirmar identidad
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-snug">{description}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0 transition cursor-pointer disabled:opacity-50"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {itemSummary && (
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2 text-xs text-slate-700 font-medium leading-snug">
            {itemSummary}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5" autoComplete="off">
          <div>
            <label
              htmlFor="identity-password-input"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Contraseña de acceso
            </label>
            <div className="relative">
              <input
                ref={passwordInputRef}
                id="identity-confirm-secret"
                name="ibnias_identity_confirm"
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  markUserInteraction();
                  setPassword(e.target.value);
                }}
                placeholder="Ingrese su contraseña"
                {...antiAutofillProps}
                autoFocus
                required
                className="w-full h-11 rounded-xl border border-slate-200 bg-white pl-3.5 pr-11 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                disabled={submitting}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center justify-center cursor-pointer"
                aria-label={showPass ? 'Ocultar contraseña' : 'Ver contraseña'}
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
              className="h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-700 text-sm font-semibold transition cursor-pointer disabled:opacity-55"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || !password.trim()}
              className={`h-11 rounded-xl text-sm font-semibold transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 ${
                isDelete
                  ? 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
                  : 'bg-[#1E40AF] hover:bg-[#1D4ED8] text-white'
              }`}
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Verificando...</span>
                </>
              ) : (
                <span>Confirmar</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
