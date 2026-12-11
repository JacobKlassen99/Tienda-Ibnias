import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, X } from 'lucide-react';
import { useRegisterBackDismissible } from '../hooks/useBackNavigation';

export interface CustomSelectOptionItem {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export type CustomSelectOptionInput =
  | string
  | number
  | {
      value: string | number;
      label: string;
      description?: string;
      disabled?: boolean;
    };

interface CustomSelectProps {
  value: string | number;
  onChange: (value: string) => void;
  options: readonly CustomSelectOptionInput[];
  placeholder?: string;
  disabled?: boolean;
  size?: 'sm' | 'md' | 'lg';
  ariaLabel?: string;
  sheetTitle?: string;
  id?: string;
  className?: string;
  buttonClassName?: string;
  align?: 'left' | 'right';
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-9 px-3 text-xs rounded-xl',
  md: 'h-10 px-3 text-xs sm:text-sm rounded-xl',
  lg: 'h-12 px-3.5 text-sm rounded-xl',
};

export const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Seleccione una opción...',
  disabled = false,
  size = 'md',
  ariaLabel,
  sheetTitle,
  id,
  className = '',
  buttonClassName = '',
  align = 'left',
}) => {
  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  useRegisterBackDismissible(open, () => setOpen(false));
  const [isMobileSheet, setIsMobileSheet] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [dropdownStyle, setDropdownStyle] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    openUpward: boolean;
  } | null>(null);

  const normalizedOptions = useMemo<CustomSelectOptionItem[]>(() => {
    return options.map((opt) => {
      if (typeof opt === 'string' || typeof opt === 'number') {
        const str = String(opt);
        return { value: str, label: str };
      }
      return {
        value: String(opt.value),
        label: opt.label,
        description: opt.description,
        disabled: opt.disabled,
      };
    });
  }, [options]);

  const stringValue = String(value ?? '');
  const selectedIndex = useMemo(
    () => normalizedOptions.findIndex((o) => o.value === stringValue),
    [normalizedOptions, stringValue]
  );
  const selectedOption = selectedIndex >= 0 ? normalizedOptions[selectedIndex] : null;

  const updateViewportMode = () => {
    if (typeof window !== 'undefined') {
      setIsMobileSheet(window.matchMedia('(max-width: 639px)').matches);
    }
  };

  const computeDropdownPosition = () => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === 'undefined') return;
    const rect = trigger.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const gap = 6;
    const spaceBelow = viewportH - rect.bottom - gap - 12;
    const spaceAbove = rect.top - gap - 12;
    const openUpward = spaceBelow < 200 && spaceAbove > spaceBelow;
    const availableHeight = Math.max(140, Math.min(280, openUpward ? spaceAbove : spaceBelow));

    const width = Math.min(Math.max(rect.width, 148), viewportW - 16);
    let left = align === 'right' ? rect.right - width : rect.left;
    if (left + width > viewportW - 8) {
      left = Math.max(8, viewportW - width - 8);
    }
    if (left < 8) left = 8;

    const top = openUpward
      ? Math.max(8, rect.top - gap - availableHeight)
      : Math.min(viewportH - availableHeight - 8, rect.bottom + gap);

    setDropdownStyle({
      top,
      left,
      width,
      maxHeight: availableHeight,
      openUpward,
    });
  };

  const openMenu = () => {
    if (disabled || normalizedOptions.length === 0) return;
    updateViewportMode();
    const firstEnabled =
      selectedIndex >= 0 && !normalizedOptions[selectedIndex]?.disabled
        ? selectedIndex
        : normalizedOptions.findIndex((o) => !o.disabled);
    setHighlightedIndex(firstEnabled);
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open || isMobileSheet) return;
    computeDropdownPosition();
  }, [open, isMobileSheet, normalizedOptions.length]);

  useEffect(() => {
    if (!open) return;

    const handleResizeOrScroll = (event: Event) => {
      if (event.type === 'resize') {
        updateViewportMode();
      }
      if (
        menuRef.current &&
        event.target instanceof Node &&
        menuRef.current.contains(event.target)
      ) {
        return;
      }
      if (!isMobileSheet) {
        computeDropdownPosition();
      }
    };

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (normalizedOptions.length === 0) return;

      const moveHighlight = (step: 1 | -1) => {
        let idx = highlightedIndex;
        for (let i = 0; i < normalizedOptions.length; i += 1) {
          idx = (idx + step + normalizedOptions.length) % normalizedOptions.length;
          if (!normalizedOptions[idx]?.disabled) {
            setHighlightedIndex(idx);
            break;
          }
        }
      };

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        moveHighlight(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        moveHighlight(-1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        const first = normalizedOptions.findIndex((o) => !o.disabled);
        if (first >= 0) setHighlightedIndex(first);
      } else if (event.key === 'End') {
        event.preventDefault();
        for (let i = normalizedOptions.length - 1; i >= 0; i -= 1) {
          if (!normalizedOptions[i]?.disabled) {
            setHighlightedIndex(i);
            break;
          }
        }
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        const item = normalizedOptions[highlightedIndex];
        if (item && !item.disabled) {
          onChange(item.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    window.addEventListener('resize', handleResizeOrScroll);
    window.addEventListener('scroll', handleResizeOrScroll, true);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('resize', handleResizeOrScroll);
      window.removeEventListener('scroll', handleResizeOrScroll, true);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, isMobileSheet, highlightedIndex, normalizedOptions, onChange]);

  // Auto-scroll highlighted / selected option into view inside menu
  useEffect(() => {
    if (!open || !menuRef.current) return;
    const targetIdx = highlightedIndex >= 0 ? highlightedIndex : selectedIndex;
    if (targetIdx < 0) return;
    const el = menuRef.current.querySelector<HTMLElement>(`[data-option-idx="${targetIdx}"]`);
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [open, highlightedIndex, selectedIndex]);

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      if (!open) {
        e.preventDefault();
        openMenu();
      }
    }
  };

  const handleSelectOption = (opt: CustomSelectOptionItem) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const portalContent =
    open && typeof document !== 'undefined'
      ? createPortal(
          isMobileSheet ? (
            <div className="fixed inset-0 z-[130] flex flex-col justify-end bg-slate-900/45 backdrop-blur-xs">
              <div
                ref={menuRef}
                role="listbox"
                id={listboxId}
                aria-label={ariaLabel || sheetTitle || 'Opciones'}
                className="w-full bg-white rounded-t-3xl border-t border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
              >
                <div className="pt-2.5 pb-1 flex justify-center shrink-0">
                  <span className="h-1 w-10 rounded-full bg-slate-300" />
                </div>
                <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
                  <span className="text-sm font-bold text-slate-900 truncate">
                    {sheetTitle || ariaLabel || 'Seleccionar'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                    aria-label="Cerrar selector"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="overflow-y-auto p-2 space-y-1 pb-safe">
                  {normalizedOptions.map((opt, idx) => {
                    const isSelected = opt.value === stringValue;
                    return (
                      <button
                        key={`${opt.value}-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        data-option-idx={idx}
                        disabled={opt.disabled}
                        onClick={() => handleSelectOption(opt)}
                        className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left text-sm transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          isSelected
                            ? 'bg-blue-50 text-blue-700 font-semibold'
                            : 'text-slate-800 hover:bg-slate-100/80 font-medium'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <span className="block leading-snug break-words">{opt.label}</span>
                          {opt.description && (
                            <span className="block text-[11px] font-medium text-slate-500 tabular-nums mt-0.5">
                              {opt.description}
                            </span>
                          )}
                        </div>
                        {isSelected && <Check className="h-4 w-4 text-blue-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            dropdownStyle && (
              <div
                ref={menuRef}
                role="listbox"
                id={listboxId}
                aria-label={ariaLabel || 'Opciones'}
                style={{
                  position: 'fixed',
                  top: `${dropdownStyle.top}px`,
                  left: `${dropdownStyle.left}px`,
                  width: `${dropdownStyle.width}px`,
                  maxHeight: `${dropdownStyle.maxHeight}px`,
                }}
                className="z-[130] rounded-2xl bg-white/95 backdrop-blur-xl border border-slate-200/95 shadow-xl shadow-slate-900/10 p-1.5 overflow-y-auto admin-scroll"
              >
                {normalizedOptions.map((opt, idx) => {
                  const isSelected = opt.value === stringValue;
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-option-idx={idx}
                      disabled={opt.disabled}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => handleSelectOption(opt)}
                      className={`w-full min-h-[36px] px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left text-xs sm:text-sm transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        isSelected
                          ? 'bg-blue-50 text-blue-700 font-semibold'
                          : isHighlighted
                            ? 'bg-slate-100 text-slate-900 font-medium'
                            : 'text-slate-700 hover:bg-slate-100/80 font-medium'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <span className="block leading-snug break-words">{opt.label}</span>
                        {opt.description && (
                          <span className="block text-[11px] font-medium text-slate-500 tabular-nums mt-0.5">
                            {opt.description}
                          </span>
                        )}
                      </div>
                      {isSelected && <Check className="h-3.5 w-3.5 text-blue-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )
          ),
          document.body
        )
      : null;

  return (
    <div className={`relative ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className={`w-full ${SIZE_CLASSES[size]} border border-slate-200 bg-slate-50/90 hover:bg-white text-left flex items-center justify-between gap-2 transition focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed disabled:bg-slate-100 ${
          open ? 'bg-white border-blue-600 ring-2 ring-blue-600/20' : ''
        } ${buttonClassName}`}
      >
        <span
          className={`min-w-0 flex-1 text-left ${
            selectedOption?.description ? 'leading-tight py-0.5' : 'truncate'
          } ${
            selectedOption ? 'text-slate-900 font-medium' : 'text-slate-400 font-normal'
          }`}
        >
          {selectedOption ? (
            selectedOption.description ? (
              <>
                <span className="block truncate">{selectedOption.label}</span>
                <span className="block text-[10.5px] font-medium text-slate-500 tabular-nums truncate">
                  {selectedOption.description}
                </span>
              </>
            ) : (
              selectedOption.label
            )
          ) : (
            placeholder
          )}
        </span>
        <ChevronDown
          className={`h-4 w-4 text-slate-400 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-blue-600' : ''
          }`}
        />
      </button>
      {portalContent}
    </div>
  );
};
