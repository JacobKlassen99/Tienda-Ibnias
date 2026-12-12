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
    ? 'Para eliminar este registro, ingresa tu contraseña de acceso.'
    : 'Para editar este registro, ingresa tu contraseña de acceso.';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || submitting) return;
    await onConfirm(password);
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-xs no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="identity-confirm-title"
    >
      <div className="w-full max-w-sm rounded-3xl bg-white border border-slate-200 shadow-2xl p-6 relative space-y-4">
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="absolute right-4 top-4 h-8 w-8 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition cursor-pointer disabled:opacity-50"
          aria-label="Cerrar"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="text-center space-y-3">
          <div className="h-12 w-12 rounded-full bg-rose-50 border border-rose-200 text-[#D20201] flex items-center justify-center mx-auto">
            <Lock className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h3
              id="identity-confirm-title"
              className="text-base font-bold text-slate-900 leading-tight"
            >
              Confirmar identidad
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{description}</p>
          </div>
        </div>

        {itemSummary && (
          <div className="rounded-2xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 text-xs text-slate-800 font-medium leading-snug">
            {itemSummary}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5" autoComplete="off">
          <div>
            <label
              htmlFor="identity-confirm-secret"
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
                className="w-full h-11 rounded-xl border border-slate-200 bg-white pl-3.5 pr-11 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#D20201]/20 focus:border-[#D20201] transition disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                disabled={submitting}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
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
              className="h-11 rounded-xl bg-[#D20201] hover:bg-[#B80201] text-white text-sm font-semibold shadow-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55"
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
