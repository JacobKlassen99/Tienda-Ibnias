import { useEffect, useRef } from 'react';

export interface AntiAutofillPasswordOptions {
  value: string;
  onResetEmpty: () => void;
  activeKey: boolean | string | number;
  disabled?: boolean;
}

/**
 * Protección defensiva contra autocompletado/inyección visual del navegador en campos
 * administrativos o de confirmación de contraseña, sin bloquear entrada manual, pegado ni toggle ver/ocultar.
 */
export function useAntiAutofillPassword<T extends HTMLInputElement = HTMLInputElement>({
  value,
  onResetEmpty,
  activeKey,
  disabled = false,
}: AntiAutofillPasswordOptions) {
  const inputRef = useRef<T | null>(null);
  const userInteractedRef = useRef(false);

  useEffect(() => {
    userInteractedRef.current = false;
    const clearPhantomDomValue = () => {
      const el = inputRef.current;
      if (!el) return;
      if (!userInteractedRef.current && el.value !== '' && value === '') {
        el.value = '';
        onResetEmpty();
      }
    };
    clearPhantomDomValue();
    const t1 = window.setTimeout(clearPhantomDomValue, 60);
    const t2 = window.setTimeout(clearPhantomDomValue, 220);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [activeKey]);

  const markUserInteraction = () => {
    userInteractedRef.current = true;
  };

  const handleFocusGuard = () => {
    const el = inputRef.current;
    if (el && !userInteractedRef.current && value === '' && el.value !== '') {
      el.value = '';
    }
  };

  return {
    inputRef,
    markUserInteraction,
    antiAutofillProps: {
      autoComplete: 'new-password' as const,
      'data-lpignore': 'true',
      'data-1p-ignore': 'true',
      'data-bwignore': 'true',
      'data-form-type': 'other',
      spellCheck: false,
      autoCapitalize: 'none',
      autoCorrect: 'off',
      disabled,
      onFocus: handleFocusGuard,
      onKeyDown: markUserInteraction,
      onPaste: markUserInteraction,
    },
  };
}
