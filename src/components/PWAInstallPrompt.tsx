import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  X,
} from 'lucide-react';
import {
  InstallGuideStep,
  usePWAInstall,
} from '../hooks/usePWAInstall';
import { OFFICIAL_APP_ICON_URL } from '../utils/brandAssets';

interface PWAInstallPromptProps {
  /** Oculta temporalmente si hay un banner de actualización PWA activo para evitar solapamientos */
  suppressed?: boolean;
  /** Ajusta la posición vertical cuando existe barra de navegación móvil inferior */
  hasBottomNav?: boolean;
}

const StepIcon: React.FC<{ icon: InstallGuideStep['icon'] }> = ({ icon }) => {
  switch (icon) {
    case 'share':
      return <Share className="h-3.5 w-3.5 text-[#007AFF]" />;
    case 'plus-square':
      return <PlusSquare className="h-3.5 w-3.5 text-[#007AFF]" />;
    case 'check':
      return <CheckCircle2 className="h-3.5 w-3.5 text-[#007AFF]" />;
    case 'menu':
      return <MoreVertical className="h-3.5 w-3.5 text-[#007AFF]" />;
    case 'download':
      return <Download className="h-3.5 w-3.5 text-[#007AFF]" />;
  }
};

export const PWAInstallPrompt: React.FC<PWAInstallPromptProps> = ({
  suppressed = false,
  hasBottomNav = false,
}) => {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    installGuide,
    shouldShowPrompt,
    dismissForSession,
    install,
  } = usePWAInstall();

  const [showManualSteps, setShowManualSteps] = useState(false);
  const [installing, setInstalling] = useState(false);

  // Al cambiar de plataforma o si se instala, restablece el panel expandido
  useEffect(() => {
    if (isInstalled) {
      setShowManualSteps(false);
    }
  }, [isInstalled]);

  if (suppressed || isInstalled || !shouldShowPrompt) {
    return null;
  }

  const handleInstallAction = async () => {
    if (isIOS) {
      setShowManualSteps((v) => !v);
      return;
    }
    if (isInstallable) {
      setInstalling(true);
      try {
        const outcome = await install();
        if (outcome === 'unavailable') {
          setShowManualSteps(true);
        }
      } finally {
        setInstalling(false);
      }
      return;
    }
    setShowManualSteps((v) => !v);
  };

  // En iOS/iPadOS mostramos directamente la tarjeta adaptada con las 3 instrucciones claras
  const stepsVisible = isIOS || showManualSteps;

  return (
    <div
      data-pwa-install-card="true"
      role="region"
      aria-label="Invitación para instalar Tienda Ibnias"
      className={`no-print pointer-events-none fixed inset-x-3 z-[60] flex justify-center md:inset-x-auto md:right-5 md:justify-end ${
        hasBottomNav
          ? 'bottom-[calc(70px+env(safe-area-inset-bottom,0px))] md:bottom-5'
          : 'bottom-[calc(14px+env(safe-area-inset-bottom,0px))] md:bottom-5'
      }`}
    >
      <div className="pointer-events-auto w-full max-w-[364px] rounded-[22px] bg-white/82 backdrop-blur-2xl border border-white/85 ring-1 ring-slate-900/8 shadow-[0_18px_46px_-12px_rgba(15,23,42,0.26),0_2px_10px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] p-3.5 text-slate-900 transition-all duration-200">
        {/* Cabecera estilo Liquid Glass iOS */}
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
                Tienda Ibnias
              </p>
              <button
                type="button"
                onClick={dismissForSession}
                aria-label="Cerrar invitación de instalación"
                title="Cerrar"
                className="-mt-1 -mr-1 h-7 w-7 rounded-full bg-slate-900/[0.06] hover:bg-slate-900/[0.12] active:scale-95 text-slate-500 hover:text-slate-800 flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <X className="h-3.5 w-3.5" strokeWidth={2.4} />
              </button>
            </div>
            <p className="mt-0.5 text-[12px] leading-snug text-slate-600">
              Instala la aplicación para acceder directamente desde tu dispositivo
            </p>
          </div>
        </div>

        {/* Instrucciones paso a paso (siempre visibles en iPhone/iPad; desplegables si el navegador no soporta beforeinstallprompt) */}
        {stepsVisible && (
          <div
            data-pwa-install-steps="true"
            className="mt-3 rounded-2xl bg-white/75 border border-slate-200/80 px-3 py-2.5 space-y-2"
          >
            {installGuide.note && (
              <p className="text-[11px] font-medium text-slate-600 leading-snug">
                {installGuide.note}
              </p>
            )}
            <ol className="space-y-1.5">
              {installGuide.steps.map((step) => (
                <li key={step.number} className="flex items-start gap-2 text-[12px] leading-snug">
                  <span className="h-5 w-5 rounded-md bg-[#007AFF]/10 flex items-center justify-center shrink-0 mt-0.5">
                    <StepIcon icon={step.icon} />
                  </span>
                  <span className="min-w-0 text-slate-800">
                    <span className="font-semibold">
                      {step.number}. {step.title}
                    </span>
                    {step.hint && (
                      <span className="block text-[11px] text-slate-500">{step.hint}</span>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {/* Acción principal azul estilo iOS */}
        {!isIOS && (
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              id="pwa-auto-install-btn"
              onClick={() => void handleInstallAction()}
              disabled={installing}
              className="flex-1 h-9 px-3.5 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] active:bg-[#0055B3] text-white text-[12.5px] font-semibold shadow-[0_6px_16px_-6px_rgba(0,122,255,0.65)] transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-70"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>
                {installing
                  ? 'Abriendo instalador...'
                  : showManualSteps && !isInstallable
                    ? 'Ocultar instrucciones'
                    : 'Instalar aplicación'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
