import React from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { WriteStatus } from '../types';

interface WriteStatusNoticeProps {
  status: WriteStatus;
  message?: string | null;
  verifying?: boolean;
  onVerify?: () => void;
  className?: string;
}

export const WriteStatusNotice: React.FC<WriteStatusNoticeProps> = ({
  status,
  message,
  verifying = false,
  onVerify,
  className = '',
}) => {
  if (status === 'idle') return null;

  if (status === 'saving') {
    return (
      <div
        role="status"
        data-write-status={status}
        className={`px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 text-blue-800 text-xs flex items-center gap-2 ${className}`}
      >
        <Loader2 className="h-4 w-4 animate-spin shrink-0 text-blue-600" />
        <span className="font-medium">
          {message || 'Guardando registro...'}
        </span>
      </div>
    );
  }

  if (status === 'saved') {
    return (
      <div
        role="status"
        className={`px-3 py-2 rounded-xl border border-[#CFE8D7] bg-[#EAF5EE] text-[#21633E] text-xs flex items-center gap-2 ${className}`}
      >
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span className="font-medium">
          {message || 'Guardado correctamente.'}
        </span>
      </div>
    );
  }

  if (status === 'pending_confirmation') {
    return (
      <div
        role="alert"
        data-write-status={status}
        className={`px-3 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs flex items-center justify-between gap-2.5 flex-wrap ${className}`}
      >
        <div className="flex items-start gap-2 min-w-0 flex-1">
          {verifying ? (
            <Loader2 className="h-4 w-4 animate-spin shrink-0 text-amber-700 mt-0.5" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
          )}
          <div className="min-w-0">
            <p className="font-bold leading-snug">Pendiente de confirmación</p>
            <p className="text-[11px] text-amber-800 leading-snug mt-0.5">
              {message ||
                'La respuesta tardó más de lo esperado. Verificando si la operación ya se guardó antes de permitir un nuevo envío.'}
            </p>
          </div>
        </div>
        {onVerify && (
          <button
            type="button"
            onClick={onVerify}
            disabled={verifying}
            className="h-8 px-2.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/70 text-amber-900 text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-55"
          >
            <RefreshCw className={`h-3 w-3 ${verifying ? 'animate-spin' : ''}`} />
            <span>{verifying ? 'Verificando...' : 'Verificar estado'}</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      role="alert"
      className={`px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs flex items-start gap-2 ${className}`}
    >
      <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
      <span className="font-medium leading-snug">
        {message || 'No se pudo completar la operación.'}
      </span>
    </div>
  );
};
