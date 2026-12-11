import React from 'react';
import { Download } from 'lucide-react';
import {
  triggerReopenPWAInstallPrompt,
  usePWAInstall,
} from '../hooks/usePWAInstall';

/**
 * Botón discreto en la navegación para volver a abrir la invitación o lanzar la instalación
 * cuando el usuario la cerró durante la sesión actual. Se oculta por completo en modo instalado.
 */
export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, dismissedInSession, install } = usePWAInstall();

  if (isInstalled || !dismissedInSession) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome !== 'unavailable') return;
    }
    triggerReopenPWAInstallPrompt();
  };

  return (
    <button
      id="pwa-install-btn"
      type="button"
      onClick={() => void handleClick()}
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold shadow-xs transition active:scale-95 touch-manipulation cursor-pointer"
      title="Instalar Tienda Ibnias en tu dispositivo"
    >
      <Download className="h-3.5 w-3.5 shrink-0" />
      <span>Instalar aplicación</span>
    </button>
  );
};
