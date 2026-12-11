import React, { useContext, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ChevronRight } from 'lucide-react';

export interface AdminScreenHeaderSlotContextValue {
  slotElement: HTMLElement | null;
  registerMountedHeader: () => () => void;
  fallbackOnBack?: () => void;
}

const AdminScreenHeaderSlotContext =
  React.createContext<AdminScreenHeaderSlotContextValue | null>(null);

export const AdminScreenHeaderSlotProvider: React.FC<{
  value: AdminScreenHeaderSlotContextValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <AdminScreenHeaderSlotContext.Provider value={value}>
    {children}
  </AdminScreenHeaderSlotContext.Provider>
);

/**
 * Desplaza inmediatamente al inicio la vista activa (contenedor de escritorio, móvil o ventana).
 */
export function scrollAdminToTop(): void {
  if (typeof window === 'undefined') return;
  const scrollContainer = document.getElementById('admin-content-scroll');
  if (scrollContainer) {
    scrollContainer.scrollTop = 0;
  }
  const mobileScrollContainer = document.getElementById('admin-content-scroll-mobile');
  if (mobileScrollContainer) {
    mobileScrollContainer.scrollTop = 0;
  }
  window.scrollTo({ top: 0, behavior: 'auto' });
}

export interface AdminMobileHeaderOverride {
  title: string;
  subtitle?: string;
  onBack: () => void;
  rightActions?: React.ReactNode;
}

interface MobileSubScreenHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightActions?: React.ReactNode;
  className?: string;
  /**
   * Mantiene el encabezado fijo fuera del contenedor con scroll (cuando existe el slot externo)
   * o como sticky de respaldo en renderizados aislados.
   */
  sticky?: boolean;
}

/**
 * Encabezado fijo unificado para pantallas y fichas internas de Administración.
 * Se renderiza fuera del contenedor con scroll vía portal hacia la franja fija de nivel 2 (`h-14`).
 */
export const MobileSubScreenHeader: React.FC<MobileSubScreenHeaderProps> = ({
  title,
  subtitle,
  onBack,
  rightActions,
  className = '',
  sticky = true,
}) => {
  const slotContext = useContext(AdminScreenHeaderSlotContext);
  const slotElement = sticky ? slotContext?.slotElement ?? null : null;
  const effectiveOnBack = onBack || slotContext?.fallbackOnBack;

  useLayoutEffect(() => {
    if (!sticky || !slotContext) return;
    return slotContext.registerMountedHeader();
  }, [sticky, slotContext]);

  const sanitizedClassName = slotElement
    ? className.replace(/\bhidden\b/g, '').replace(/\blg:flex\b/g, '').trim()
    : className;

  const content = (
    <div
      data-admin-sticky-header="true"
      className={`flex items-center justify-between gap-2.5 h-14 ${
        slotElement
          ? 'w-full px-3.5 sm:px-5 lg:px-4 xl:px-5 bg-[#f3f5f8] border-b border-slate-200'
          : sticky
          ? 'sticky top-0 z-30 -mx-3.5 sm:-mx-5 lg:-mx-4 xl:-mx-5 px-3.5 sm:px-5 lg:px-4 xl:px-5 bg-[#f3f5f8] border-b border-slate-200 shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
          : 'pb-2.5 border-b border-slate-200/80 mb-3'
      } ${sanitizedClassName}`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        {effectiveOnBack && (
          <button
            type="button"
            onClick={effectiveOnBack}
            className="h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:scale-[0.98] text-slate-700 flex items-center justify-center shrink-0 cursor-pointer transition"
            aria-label="Volver"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 leading-tight truncate">
            {title}
          </h2>
          {subtitle && (
            <p className="text-[11px] text-slate-500 leading-tight truncate mt-0.5">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {rightActions && <div className="flex items-center gap-1.5 shrink-0">{rightActions}</div>}
    </div>
  );

  if (slotElement) {
    return createPortal(content, slotElement);
  }

  return content;
};

export const AdminStickyScreenHeader = MobileSubScreenHeader;

interface MobileMenuRowProps {
  icon: React.ReactNode;
  title: string;
  value?: string;
  iconClassName?: string;
  onClick: () => void;
}

/**
 * Acceso en lista compacta estilo iOS Settings para navegar a pantallas internas en celular.
 */
export const MobileMenuRow: React.FC<MobileMenuRowProps> = ({
  icon,
  title,
  value,
  iconClassName = 'bg-sky-50 text-sky-700',
  onClick,
}) => {
  return (
    <button
      type="button"
      onClick={() => {
        onClick();
        scrollAdminToTop();
      }}
      className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left bg-white hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer"
    >
      <div className="flex items-center gap-3 min-w-0">
        <span
          className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${iconClassName}`}
        >
          {icon}
        </span>
        <span className="text-sm font-semibold text-slate-900 truncate">{title}</span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {value && (
          <span className="text-xs font-medium text-slate-500 tabular-nums whitespace-nowrap">
            {value}
          </span>
        )}
        <ChevronRight className="h-4 w-4 text-slate-400" />
      </div>
    </button>
  );
};
