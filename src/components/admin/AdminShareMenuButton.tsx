import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileDown, FileSpreadsheet, Printer, Share } from 'lucide-react';
import { useRegisterBackDismissible } from '../../hooks/useBackNavigation';

export interface AdminShareExtraOption {
  id: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}

export interface AdminShareMenuButtonProps {
  onPrint?: () => void;
  onSavePdf?: () => void;
  onExportExcel?: () => void;
  extraOptions?: AdminShareExtraOption[];
  disabled?: boolean;
  ariaLabel?: string;
  title?: string;
}

interface MenuCoords {
  top: number;
  left: number;
}

const MENU_WIDTH = 196;

/**
 * Botón unificado de compartir (Imprimir, Guardar PDF, Exportar Excel)
 * - Fondo blanco, borde fino, esquinas redondeadas, icono Share azul sin texto visible.
 * - Desplegable renderizado en portal posicionado dentro del viewport para evitar recortes.
 */
export const AdminShareMenuButton: React.FC<AdminShareMenuButtonProps> = ({
  onPrint,
  onSavePdf,
  onExportExcel,
  extraOptions,
  disabled = false,
  ariaLabel = 'Compartir y exportar',
  title = 'Compartir',
}) => {
  const [open, setOpen] = useState(false);
  useRegisterBackDismissible(open, () => setOpen(false));
  const [coords, setCoords] = useState<MenuCoords>({ top: 0, left: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const hasStandardActions = Boolean(onPrint || onSavePdf || onExportExcel);
  const hasExtra = Boolean(extraOptions && extraOptions.length > 0);
  const hasAnyAction = hasStandardActions || hasExtra;

  const updatePosition = () => {
    const btn = buttonRef.current;
    if (!btn || typeof window === 'undefined') return;
    const rect = btn.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const estimatedH = 160;

    let left = rect.right - MENU_WIDTH;
    if (left < 10) left = 10;
    if (left + MENU_WIDTH > viewportW - 10) {
      left = Math.max(10, viewportW - MENU_WIDTH - 10);
    }

    let top = rect.bottom + 6;
    if (top + estimatedH > viewportH - 12 && rect.top - estimatedH - 6 > 12) {
      top = Math.max(12, rect.top - estimatedH - 6);
    }

    setCoords({ top, left });
  };

  useEffect(() => {
    if (!open) return;

    updatePosition();

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (
        (buttonRef.current && buttonRef.current.contains(target)) ||
        (menuRef.current && menuRef.current.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    const handleScrollOrResize = () => {
      setOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open]);

  if (!hasAnyAction) return null;

  const runAction = (fn?: () => void) => {
    setOpen(false);
    if (fn) fn();
  };

  const menuContent = (
    <div
      ref={menuRef}
      role="menu"
      aria-label={ariaLabel}
      data-admin-share-menu="true"
      style={{
        position: 'fixed',
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        width: `${MENU_WIDTH}px`,
      }}
      className="z-[95] rounded-xl bg-white border border-slate-200 shadow-xl py-1.5"
    >
      {extraOptions?.map((opt) => (
        <button
          key={opt.id}
          type="button"
          role="menuitem"
          disabled={opt.disabled}
          onClick={() => runAction(opt.onClick)}
          className="w-full px-3 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100 flex items-center gap-2.5 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <span className="shrink-0 flex items-center justify-center">{opt.icon}</span>
          <span className="truncate">{opt.label}</span>
        </button>
      ))}

      {hasExtra && hasStandardActions && (
        <div className="my-1 border-t border-slate-100" role="separator" />
      )}

      {onPrint && (
        <button
          type="button"
          role="menuitem"
          onClick={() => runAction(onPrint)}
          className="w-full px-3 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100 flex items-center gap-2.5 transition cursor-pointer"
        >
          <Printer className="h-4 w-4 text-blue-600 shrink-0" />
          <span>Imprimir</span>
        </button>
      )}

      {onSavePdf && (
        <button
          type="button"
          role="menuitem"
          onClick={() => runAction(onSavePdf)}
          className="w-full px-3 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100 flex items-center gap-2.5 transition cursor-pointer"
        >
          <FileDown className="h-4 w-4 text-red-600 shrink-0" />
          <span>Guardar PDF</span>
        </button>
      )}

      {onExportExcel && (
        <button
          type="button"
          role="menuitem"
          onClick={() => runAction(onExportExcel)}
          className="w-full px-3 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100 flex items-center gap-2.5 transition cursor-pointer"
        >
          <FileSpreadsheet className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>Exportar Excel</span>
        </button>
      )}
    </div>
  );

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          if (!open) updatePosition();
          setOpen((prev) => !prev);
        }}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        title={title}
        data-admin-share-button="true"
        className="h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-blue-600 flex items-center justify-center shrink-0 transition touch-manipulation cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
      >
        <Share className="h-4 w-4 text-blue-600" />
      </button>
      {open &&
        (typeof document !== 'undefined' ? createPortal(menuContent, document.body) : menuContent)}
    </>
  );
};
