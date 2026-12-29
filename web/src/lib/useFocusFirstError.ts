import { useEffect, type RefObject } from 'react';

/** Al llegar errores de un envío, el foco va al primer campo que los tenga. */
export function useFocusFirstError(form: RefObject<HTMLFormElement | null>, errors: Record<string, string>): void {
  useEffect(() => {
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [form, errors]);
}
