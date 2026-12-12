import React from 'react';
import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import { OFFICIAL_APP_ICON_URL } from '../utils/brandAssets';

interface PWAUpdateBannerProps {
  show: boolean;
  updating: boolean;
  blockedReason?: string | null;
  hasBottomNav?: boolean;
  onUpdate: () => void;
  onDismiss: () => void;
}

export const PWAUpdateBanner: React.FC<PWAUpdateBannerProps> = ({
  show,
  updating,
  blockedReason = null,
  hasBottomNav = false,
  onUpdate,
  onDismiss,
}) => {
  if (!show) return null;

  return (
    <div
      data-pwa-update-card="true"
      role="region"
      aria-live="polite"
      aria-label="Nueva versión disponible de Tienda Ibnias"
      className={`no-print pointer-events-none fixed inset-x-3 z-[60] flex justify-center md:inset-x-auto md:right-5 md:justify-end ${
        hasBottomNav
          ? 'bottom-[calc(70px+env(safe-area-inset-bottom,0px))] md:bottom-5'
          : 'bottom-[calc(14px+env(safe-area-inset-bottom,0px))] md:bottom-5'
      }`}
    >
      <div className="pointer-events-auto w-full max-w-[364px] rounded-[22px] bg-white/82 backdrop-blur-2xl border border-white/85 ring-1 ring-slate-900/8 shadow-[0_18px_46px_-12px_rgba(15,23,42,0.26),0_2px_10px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] p-3.5 text-slate-900 transition-all duration-200">
        {/* Cabecera estilo Liquid Glass iOS idéntica a la tarjeta de instalación */}
        <div className="flex items-start gap-3">
          <img
            src={OFFICIAL_APP_ICON_URL}
            alt="Icono de Tienda Ibnias"
            className="h-12 w-12 rounded-[13px] shadow-[0_6px_16px_-4px_rgba(185,28,28,0.45)] shrink-0 object-contain"
            loading="eager"
            decoding="async"
          />

          <div className="min-w-0 flex-1 pr-1">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[14px] font-bold tracking-tight text-slate-950 leading-tight">
                Nueva versión disponible
              </p>
              <button
                type="button"
                onClick={onDismiss}
                disabled={updating}
                aria-label="Cerrar notificación de actualización"
                title="Cerrar"
                className="-mt-1 -mr-1 h-7 w-7 rounded-full bg-slate-900/[0.06] hover:bg-slate-900/[0.12] active:scale-95 text-slate-500 hover:text-slate-800 flex items-center justify-center transition cursor-pointer shrink-0 disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" strokeWidth={2.4} />
              </button>
            </div>
            <p className="mt-0.5 text-[12px] leading-snug text-slate-600">
              Actualiza Tienda Ibnias para aplicar las últimas mejoras.
            </p>
          </div>
        </div>

        {blockedReason && (
          <div
            role="status"
            data-pwa-update-blocked="true"
            className="mt-2.5 rounded-xl bg-amber-50/95 border border-amber-200 px-3 py-2 text-[11.5px] font-medium text-amber-900 flex items-start gap-2"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-700" />
            <span className="leading-snug">{blockedReason}</span>
          </div>
        )}

        {/* Acción principal azul estilo iOS */}
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            id="pwa-apply-update-btn"
            onClick={onUpdate}
            disabled={updating}
            className="flex-1 h-9 px-3.5 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] active:bg-[#0055B3] text-white text-[12.5px] font-semibold shadow-[0_6px_16px_-6px_rgba(0,122,255,0.65)] transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-70"
          >
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${updating ? 'animate-spin' : ''}`} />
            <span>{updating ? 'Actualizando aplicación...' : 'Actualizar aplicación'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
