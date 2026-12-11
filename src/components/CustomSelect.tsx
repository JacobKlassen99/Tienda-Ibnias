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

/**
 * Desplaza únicamente el contenedor interno del selector para mostrar
 * una opción centrada (al abrir) o visible en borde (navegación por teclado),
 * sin mover el scroll de la página principal.
 */
function scrollOptionWithinContainer(
  container: HTMLElement,
  optionEl: HTMLElement,
  mode: 'center' | 'nearest'
): void {
  const containerRect = container.getBoundingClientRect();
  const optionRect = optionEl.getBoundingClientRect();
  if (containerRect.height <= 0 || optionRect.height <= 0) return;

  const optionTop = optionRect.top - containerRect.top + container.scrollTop;
  const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);

  if (mode === 'center') {
    const centeredTop = optionTop - container.clientHeight / 2 + optionRect.height / 2;
    container.scrollTop = Math.min(maxScroll, Math.max(0, Math.round(centeredTop)));
    return;
  }

  const optionBottom = optionTop + optionRect.height;
  if (optionTop < container.scrollTop) {
    container.scrollTop = Math.max(0, Math.round(optionTop - 6));
  } else if (optionBottom > container.scrollTop + container.clientHeight) {
    container.scrollTop = Math.min(
      maxScroll,
      Math.max(0, Math.round(optionBottom - container.clientHeight + 6))
    );
  }
}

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
  const listRef = useRef<HTMLDivElement | null>(null);
  const needsInitialScrollRef = useRef(false);
  const keyboardNavRef = useRef(false);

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
    needsInitialScrollRef.current = true;
    keyboardNavRef.current = false;
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open) {
      setDropdownStyle(null);
      needsInitialScrollRef.current = false;
      keyboardNavRef.current = false;
      return;
    }
    if (!isMobileSheet) {
      computeDropdownPosition();
    }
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
            keyboardNavRef.current = true;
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
        if (first >= 0) {
          keyboardNavRef.current = true;
          setHighlightedIndex(first);
        }
      } else if (event.key === 'End') {
        event.preventDefault();
        for (let i = normalizedOptions.length - 1; i >= 0; i -= 1) {
          if (!normalizedOptions[i]?.disabled) {
            keyboardNavRef.current = true;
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

  // Al abrir el selector (escritorio y móvil), centrar inmediatamente la opción seleccionada
  useLayoutEffect(() => {
    if (!open) return;
    if (!isMobileSheet && !dropdownStyle) return;
    if (!needsInitialScrollRef.current) return;

    const container = listRef.current;
    if (!container) return;

    const targetIdx = selectedIndex >= 0 ? selectedIndex : highlightedIndex;
    if (targetIdx < 0) {
      needsInitialScrollRef.current = false;
      return;
    }

    const scrollNow = () => {
      const activeContainer = listRef.current;
      if (!activeContainer) return;
      const el = activeContainer.querySelector<HTMLElement>(`[data-option-idx="${targetIdx}"]`);
      if (el) {
        scrollOptionWithinContainer(activeContainer, el, 'center');
      }
    };

    scrollNow();
    needsInitialScrollRef.current = false;

    const rafId =
      typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame(scrollNow)
        : 0;

    return () => {
      if (rafId && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [open, isMobileSheet, dropdownStyle, selectedIndex, highlightedIndex]);

  // Mantener visible la opción al navegar con flechas de teclado
  useEffect(() => {
    if (!open || !keyboardNavRef.current) return;
    const container = listRef.current;
    if (!container || highlightedIndex < 0) return;
    const el = container.querySelector<HTMLElement>(`[data-option-idx="${highlightedIndex}"]`);
    if (el) {
      scrollOptionWithinContainer(container, el, 'nearest');
    }
    keyboardNavRef.current = false;
  }, [open, highlightedIndex]);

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

                <div
                  ref={listRef}
                  data-select-scroll-container="true"
                  className="overflow-y-auto p-2 space-y-1 pb-safe"
                >
                  {normalizedOptions.map((opt, idx) => {
                    const isSelected = opt.value === stringValue;
                    return (
                      <button
                        key={`${opt.value}-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        data-option-idx={idx}
                        data-selected={isSelected ? 'true' : 'false'}
                        disabled={opt.disabled}
                        onClick={() => handleSelectOption(opt)}
                        className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left text-sm transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          isSelected
                            ? 'bg-[#FFF2F2] text-[#D20201] font-semibold ring-1 ring-inset ring-[#FBC5C5]'
                            : 'text-slate-800 hover:bg-slate-100 active:bg-slate-200/70 font-medium'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <span className="block leading-snug break-words">{opt.label}</span>
                          {opt.description && (
                            <span
                              className={`block text-[11px] font-medium tabular-nums mt-0.5 ${
                                isSelected ? 'text-[#B80201]/85' : 'text-slate-500'
                              }`}
                            >
                              {opt.description}
                            </span>
                          )}
                        </div>
                        {isSelected && (
                          <Check className="h-4 w-4 text-[#D20201] shrink-0" strokeWidth={2.5} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            dropdownStyle && (
              <div
                ref={(node) => {
                  menuRef.current = node;
                  listRef.current = node;
                }}
                role="listbox"
                id={listboxId}
                aria-label={ariaLabel || 'Opciones'}
                data-select-scroll-container="true"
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
                      data-selected={isSelected ? 'true' : 'false'}
                      disabled={opt.disabled}
                      onMouseEnter={() => {
                        keyboardNavRef.current = false;
                        setHighlightedIndex(idx);
                      }}
                      onClick={() => handleSelectOption(opt)}
                      className={`w-full min-h-[36px] px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left text-xs sm:text-sm transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        isSelected
                          ? isHighlighted
                            ? 'bg-[#FDE4E4] text-[#B80201] font-semibold ring-1 ring-inset ring-[#FBC5C5]'
                            : 'bg-[#FFF2F2] text-[#D20201] font-semibold ring-1 ring-inset ring-[#FBC5C5]/80'
                          : isHighlighted
                            ? 'bg-slate-100 text-slate-900 font-medium'
                            : 'text-slate-700 hover:bg-slate-100/80 font-medium'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <span className="block leading-snug break-words">{opt.label}</span>
                        {opt.description && (
                          <span
                            className={`block text-[11px] font-medium tabular-nums mt-0.5 ${
                              isSelected ? 'text-[#B80201]/85' : 'text-slate-500'
                            }`}
                          >
                            {opt.description}
                          </span>
                        )}
                      </div>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 text-[#D20201] shrink-0" strokeWidth={2.5} />
                      )}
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
        className={`w-full ${SIZE_CLASSES[size]} border border-slate-200 bg-slate-50/90 hover:bg-white text-left flex items-center justify-between gap-2 transition focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#D20201]/20 focus:border-[#D20201] cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed disabled:bg-slate-100 ${
          open ? 'bg-white border-[#D20201] ring-2 ring-[#D20201]/20' : ''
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
            open ? 'rotate-180 text-[#D20201]' : ''
          }`}
        />
      </button>
      {portalContent}
    </div>
  );
};
