import React, { useState } from 'react';
import {
  Shield,
  User,
  LogOut,
  FilePlus2,
  BarChart3,
  Settings,
  LockOpen,
  X,
} from 'lucide-react';
import { ActiveTab, UserRole } from '../types';
import { OFFICIAL_LOGO_URL } from '../utils/brandAssets';
import { PWAInstallButton } from './PWAInstallButton';
import { useRegisterBackModal } from '../hooks/useBackNavigation';

interface NavbarProps {
  currentTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  role: UserRole | null;
  adminUnlocked: boolean;
  onLogout: () => void;
}

const NAV_ITEMS: {
  id: ActiveTab;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: 'registrar', label: 'Registrar', mobileLabel: 'Registrar', icon: FilePlus2 },
  { id: 'reportes', label: 'Registros', mobileLabel: 'Registros', icon: BarChart3 },
  { id: 'admin', label: 'Administración', mobileLabel: 'Administración', icon: Settings },
];

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  onSelectTab,
  role,
  adminUnlocked,
  onLogout,
}) => {
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);
  useRegisterBackModal(confirmLogoutOpen, () => setConfirmLogoutOpen(false));

  const roleLabel = role === 'admin' ? 'Administrador' : 'Usuario';

  return (
    <>
      {/* =====================================================================
          DESKTOP: FIXED LEFT SIDEBAR (md+)
         ===================================================================== */}
      <aside
        aria-label="Navegación principal"
        className="no-print hidden md:flex fixed inset-y-0 left-0 z-30 w-64 flex-col bg-white/92 backdrop-blur-xl border-r border-slate-200/90 shadow-[4px_0_24px_-16px_rgba(15,23,42,0.12)]"
      >
        {/* Brand Identity */}
        <div className="px-4 pt-5 pb-4 border-b border-slate-100">
          <div className="py-1 flex items-center justify-center">
            <img
              src={OFFICIAL_LOGO_URL}
              alt="Tienda Ibnias"
              className="h-10 w-auto max-w-full object-contain block"
              loading="eager"
              decoding="async"
            />
          </div>
          <span className="block text-[11px] font-medium text-slate-500 mt-1.5 text-center truncate">
            Gestión administrativa
          </span>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3.5 py-5 space-y-1.5 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                id={`nav-tab-${item.id}`}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-2.5 py-2.5 rounded-2xl text-sm font-semibold border transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D20201] focus-visible:ring-offset-1 ${
                  isActive
                    ? 'bg-[#FFF2F2]/85 text-[#D20201] border-[#FBC5C5]/80 shadow-2xs'
                    : 'text-slate-700 border-transparent hover:bg-slate-50/90 hover:text-slate-950'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 ${
                      isActive ? 'liquid-glass-icon-active' : 'liquid-glass-icon'
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} />
                  </span>
                  <span className="truncate whitespace-nowrap">{item.label}</span>
                </span>
                {item.id === 'admin' && adminUnlocked && (
                  <LockOpen
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-[#D20201]' : 'text-[#D20201]/80'
                    }`}
                    aria-label="Administración desbloqueada"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom User Indicator & Session Actions */}
        <div className="p-3.5 border-t border-slate-100 space-y-2.5 bg-slate-50/60">
          <div className="flex justify-center">
            <PWAInstallButton />
          </div>

          <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-2xl bg-white border border-slate-200/80">
            <div
              className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${
                role === 'admin' ? 'liquid-glass-icon-active' : 'liquid-glass-icon'
              }`}
            >
              {role === 'admin' ? (
                <Shield className="h-4 w-4" />
              ) : (
                <User className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-900 truncate">{roleLabel}</p>
              <p className="text-[11px] text-slate-500 truncate">Sesión activa</p>
            </div>
          </div>

          <button
            id="logout-btn"
            type="button"
            onClick={() => setConfirmLogoutOpen(true)}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200/90 bg-white text-slate-700 hover:text-wine-700 hover:border-wine-200 hover:bg-wine-50/50 text-xs font-semibold transition cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      {/* =====================================================================
          MOBILE: COMPACT HEADER (< md, NO DUPLICATE NAVIGATION)
         ===================================================================== */}
      <header className="no-print sticky top-0 z-40 md:hidden shrink-0 bg-white text-slate-900 shadow-2xs border-b border-slate-200">
        <div className="px-3.5 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 flex items-center justify-center shrink-0">
              <img
                src={OFFICIAL_LOGO_URL}
                alt="Tienda Ibnias"
                className="h-7 w-auto object-contain block"
                loading="eager"
                decoding="async"
              />
            </div>
            <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500 leading-tight min-w-0 border-l border-slate-200 pl-2">
              {role === 'admin' ? (
                <Shield className="h-3 w-3 shrink-0 text-wine-700" />
              ) : (
                <User className="h-3 w-3 shrink-0 text-slate-400" />
              )}
              <span className="truncate">{roleLabel}</span>
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton />
            <button
              id="mobile-logout-btn"
              type="button"
              onClick={() => setConfirmLogoutOpen(true)}
              className="h-10 w-10 rounded-xl flex items-center justify-center text-slate-600 hover:text-wine-700 hover:bg-wine-50 active:bg-wine-100 transition touch-manipulation"
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
            >
              <LogOut className="h-5 w-5" />
            </button>
          </div>
        </div>
      </header>

      {/* =====================================================================
          MOBILE: FIXED BOTTOM NAVIGATION BAR (< md)
         ===================================================================== */}
      <nav
        aria-label="Navegación móvil"
        className="no-print fixed bottom-0 left-0 right-0 z-40 md:hidden bg-white/92 backdrop-blur-xl border-t border-slate-200/90 shadow-[0_-6px_24px_-12px_rgba(15,23,42,0.14)] px-2 pt-1.5 pb-safe"
      >
        <div className="grid grid-cols-3 gap-1 max-w-md mx-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                id={`mobile-nav-${item.id}`}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative flex flex-col items-center justify-center min-h-[48px] py-1.5 px-1 rounded-2xl transition touch-manipulation ${
                  isActive
                    ? 'text-wine-700 bg-wine-50/90 font-bold'
                    : 'text-slate-500 hover:text-slate-900 font-medium'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="text-[11px] leading-tight mt-0.5 truncate max-w-full">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* =====================================================================
          LOGOUT CONFIRMATION MODAL (Iframe-safe, no window.confirm)
         ===================================================================== */}
      {confirmLogoutOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl border border-slate-200">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl liquid-glass-icon-active flex items-center justify-center shrink-0">
                  <LogOut className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Cerrar sesión</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    ¿Desea salir de Tienda Ibnias en este dispositivo?
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmLogoutOpen(false)}
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="Cerrar diálogo"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-6 flex gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmLogoutOpen(false)}
                className="flex-1 h-11 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-sm font-semibold transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmLogoutOpen(false);
                  onLogout();
                }}
                className="flex-1 h-11 rounded-xl bg-wine-700 hover:bg-wine-600 text-white text-sm font-semibold shadow-sm shadow-wine-700/20 transition cursor-pointer"
              >
                Cerrar sesión
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
