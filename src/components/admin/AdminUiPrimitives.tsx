import React from 'react';
import { ChevronRight } from 'lucide-react';
import { MONTH_NAMES_ES } from '../../utils/adminFormat';
import { CustomSelect } from '../CustomSelect';

/**
 * Paleta sobria financiera uniforme:
 * - Color institucional / acción principal / pendientes: rojo institucional (#D20201)
 * - Ventas / pagado / cumplido: verde bosque (#15803D)
 * - Informativo / secundario: azul oscuro (#1E40AF)
 * - Neutro / cero: gris pizarra (#64748B)
 * - Advertencias / vencimientos próximos: ámbar moderado (#B45309)
 */
export const ADMIN_FIN_TONE = {
  salesBox: 'bg-[#F0FDF4] border-[#BBF7D0]',
  salesText: 'text-[#15803D]',
  expenseBox: 'bg-white border-slate-200',
  expenseText: 'text-slate-700',
  infoBox: 'bg-white border-slate-200',
  infoText: 'text-[#1E40AF]',
  pendingBox: 'bg-white border-slate-200',
  pendingText: 'text-[#D20201]',
  zeroText: 'text-[#64748B]',
  warningBox: 'bg-amber-50/90 border-amber-200',
  warningText: 'text-[#B45309]',
  dangerBox: 'bg-white border-[#FBC5C5]',
  dangerText: 'text-[#B91C1C]',
} as const;

export const ADMIN_CARD_CLASS = 'bg-white rounded-2xl border border-slate-200 shadow-2xs';

export const ADMIN_INPUT_CLASS =
  'h-10 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#D20201]/20 focus:border-[#D20201] transition';

export const ADMIN_SELECT_CLASS =
  'h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#D20201]/20 focus:border-[#D20201] transition';

export const ADMIN_BTN_PRIMARY =
  'bg-[#D20201] hover:bg-[#B80201] active:bg-[#9E0101] text-white shadow-xs transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed';

export const ADMIN_BTN_SECONDARY =
  'border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-700 transition cursor-pointer disabled:opacity-55';

export const ADMIN_BTN_SOFT_BLUE =
  'border border-slate-200 bg-white hover:bg-[#FFF2F2] text-[#D20201] transition cursor-pointer disabled:opacity-55';

/**
 * Encabezado de tabla fijo completamente opaco dentro del contenedor de desplazamiento.
 * Como el encabezado superior y el encabezado de pantalla viven fuera del área de scroll,
 * la fila `<th>` se fija limpiamente en `top-0` sin superposiciones ni fugas de bordes.
 * Usar siempre en tablas con `border-separate border-spacing-0`.
 */
export const ADMIN_STICKY_THEAD_ROW_CLASS =
  'bg-slate-100 border-b border-slate-300 text-[11px] font-semibold uppercase tracking-wider text-slate-600';

export const ADMIN_STICKY_TH_CLASS =
  'sticky top-0 z-20 bg-slate-100 border-b border-slate-300 shadow-[0_1px_0_#cbd5e1]';

interface AdminPeriodSelectorRowProps {
  month: number;
  year: number;
  yearOptions: number[];
  onMonthChange: (month: number) => void;
  onYearChange: (year: number) => void;
  withBottomDivider?: boolean;
  className?: string;
}

export const AdminPeriodSelectorRow: React.FC<AdminPeriodSelectorRowProps> = ({
  month,
  year,
  yearOptions,
  onMonthChange,
  onYearChange,
  withBottomDivider = true,
  className = '',
}) => {
  return (
    <div
      className={`${
        withBottomDivider ? 'pb-2.5 border-b border-slate-200/80' : ''
      } ${className}`}
    >
      <div className="grid grid-cols-[3fr_2fr] gap-2 w-full">
        <CustomSelect
          value={month}
          onChange={(val) => onMonthChange(Number(val))}
          ariaLabel="Mes"
          sheetTitle="Seleccionar mes"
          size="md"
          buttonClassName="font-semibold"
          options={MONTH_NAMES_ES.map((m, idx) => ({
            value: String(idx + 1),
            label: m,
          }))}
        />

        <CustomSelect
          value={year}
          onChange={(val) => onYearChange(Number(val))}
          ariaLabel="Año"
          sheetTitle="Seleccionar año"
          size="md"
          buttonClassName="font-semibold tabular-nums"
          options={yearOptions}
        />
      </div>
    </div>
  );
};

export type AdminActionTileTone =
  | 'neutral'
  | 'blue'
  | 'emerald'
  | 'emerald-outline'
  | 'crimson-outline'
  | 'amber'
  | 'violet';

export interface AdminActionTileItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  tone?: AdminActionTileTone;
  primary?: boolean;
  ariaLabel?: string;
}

interface AdminActionTileGridProps {
  items: AdminActionTileItem[];
  columns?: 2 | 3 | 4;
  className?: string;
}

const ICON_COLOR_CLASSES: Record<AdminActionTileTone, string> = {
  neutral: 'text-slate-600',
  blue: 'text-[#1E40AF]',
  emerald: 'text-[#15803D]',
  'emerald-outline': 'text-[#15803D]',
  'crimson-outline': 'text-[#B91C1C]',
  amber: 'text-[#B45309]',
  violet: 'text-violet-600',
};

const CONTAINER_TONE_CLASSES: Record<AdminActionTileTone, string> = {
  neutral: 'border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-800',
  blue: 'border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-800',
  emerald: 'border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-800',
  'emerald-outline':
    'border-[#BBD8C6] bg-white hover:bg-[#F0FDF4] active:bg-[#DCFCE7]/50 text-[#15803D]',
  'crimson-outline':
    'border-[#E5BFC2] bg-white hover:bg-rose-50/70 active:bg-rose-100/60 text-[#B91C1C]',
  amber: 'border-amber-200 bg-white hover:bg-amber-50/70 active:bg-amber-100/50 text-[#B45309]',
  violet: 'border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-800',
};

/**
 * Barra compacta de acciones con botones fit-content (~36 px), icono y texto en una línea.
 */
export const AdminActionTileGrid: React.FC<AdminActionTileGridProps> = ({
  items,
  className = '',
}) => {
  return (
    <div className={`flex flex-wrap items-center justify-start gap-2 w-full ${className}`}>
      {items.map((item) => {
        const tone = item.tone || 'neutral';
        const isPrimary = Boolean(item.primary);
        const containerClass = isPrimary
          ? 'border-[#D20201] bg-[#D20201] hover:bg-[#B80201] active:bg-[#9E0101] text-white shadow-xs'
          : item.active
          ? 'border-[#D20201] bg-[#FFF2F2] ring-1 ring-[#D20201]/20 text-[#D20201]'
          : CONTAINER_TONE_CLASSES[tone];
        const iconClass = isPrimary ? 'text-white' : ICON_COLOR_CLASSES[tone];
        const labelClass = isPrimary
          ? 'text-white font-semibold'
          : tone === 'emerald-outline'
          ? 'text-[#15803D] font-semibold'
          : tone === 'crimson-outline'
          ? 'text-[#B91C1C] font-semibold'
          : tone === 'amber'
          ? 'text-[#B45309] font-semibold'
          : 'text-slate-800 font-semibold';

        return (
          <button
            key={item.id}
            type="button"
            onClick={item.onClick}
            disabled={item.disabled}
            aria-label={item.ariaLabel || item.label}
            className={`w-auto h-9 px-3 sm:px-3.5 rounded-xl border inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition touch-manipulation cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${containerClass}`}
          >
            <span
              className={`flex items-center justify-center shrink-0 [&>svg]:h-4 [&>svg]:w-4 ${iconClass}`}
            >
              {item.icon}
            </span>
            <span className={`text-xs leading-none ${labelClass}`}>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export const ADMIN_LIQUID_GLASS_ICON_CLASS = 'liquid-glass-icon';
export const ADMIN_LIQUID_GLASS_ICON_ACTIVE_CLASS = 'liquid-glass-icon-active';

export interface AdminSubmenuCardItem {
  id: string;
  title: string;
  meta?: string;
  icon: React.ReactNode;
  iconColorClass?: string;
  variant?: 'primary' | 'secondary';
  onClick: () => void;
}

/**
 * Lista vertical uniforme de accesos para menús administrativos
 * (siempre una fila independiente por acceso en computadora y celular).
 */
export const AdminSubmenuGrid: React.FC<{
  items: AdminSubmenuCardItem[];
  columns?: 2 | 3 | 4;
  className?: string;
}> = ({ items, className = '' }) => {
  return (
    <div
      data-admin-submenu-layout="vertical"
      className={`flex flex-col gap-2 w-full ${className}`}
    >
      {items.map((item) => {
        const isPrimary = item.variant === 'primary';
        return (
          <button
            key={item.id}
            type="button"
            data-submenu-variant={isPrimary ? 'primary' : 'secondary'}
            onClick={item.onClick}
            className={`group w-full active:scale-[0.995] border rounded-xl px-3.5 py-2.5 shadow-2xs text-left transition flex items-center justify-between gap-3 min-h-[54px] cursor-pointer ${
              isPrimary
                ? 'bg-[#D20201] hover:bg-[#B80201] border-[#D20201] text-white'
                : 'bg-white hover:bg-slate-50 border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 [&>svg]:h-[18px] [&>svg]:w-[18px] ${
                  isPrimary
                    ? 'bg-white/15 border border-white/25 text-white'
                    : 'liquid-glass-icon'
                }`}
              >
                {item.icon}
              </span>
              <div className="min-w-0">
                <span
                  className={`block text-sm font-bold leading-tight truncate ${
                    isPrimary ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  {item.title}
                </span>
                {item.meta && (
                  <span
                    className={`block text-[11px] font-medium truncate mt-0.5 tabular-nums ${
                      isPrimary ? 'text-white/85' : 'text-slate-500'
                    }`}
                  >
                    {item.meta}
                  </span>
                )}
              </div>
            </div>
            <ChevronRight
              className={`h-4 w-4 shrink-0 transition-colors ${
                isPrimary
                  ? 'text-white/80 group-hover:text-white'
                  : 'text-slate-300 group-hover:text-slate-500'
              }`}
            />
          </button>
        );
      })}
    </div>
  );
};
