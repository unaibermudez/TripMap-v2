import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';

interface DialogProps {
  open: boolean;
  /**
   * Cierre pedido por la persona (Escape o la X). Sin él es una decisión obligada:
   * no hay X y Escape no cierra.
   */
  onClose?: () => void;
  title: string;
  description?: ReactNode;
  /** El pie: un solo `primary`; `danger` para lo destructivo. Sin acciones no hay pie. */
  actions?: ReactNode;
  /** `sm` (560 px) para las confirmaciones, `md` (600 px) para el resto. */
  size?: 'sm' | 'md';
  /** Una confirmación que interrumpe: `alertdialog`. */
  alert?: boolean;
  /** En móvil, una hoja pegada abajo con las acciones a todo lo ancho. */
  sheet?: boolean;
  children?: ReactNode;
}

const SHEET_DIALOG = 'max-md:mb-0 max-md:w-full max-md:max-h-[calc(100dvh-0.75rem)] max-md:rounded-t-[22px] max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0 max-md:pb-[env(safe-area-inset-bottom,0px)]';

const WIDTH = { sm: 'w-[min(35rem,calc(100%-2rem))]', md: 'w-[min(37.5rem,calc(100%-2rem))]' } as const;

/**
 * Diálogo modal sobre `<dialog>` nativo: foco atrapado, Escape cierra y el foco
 * vuelve a quien lo abrió. El interior solo existe con el diálogo abierto, así que
 * el estado de los hijos (un enlace recién creado, un formulario) se pierde al cerrar.
 * Un elemento con `data-autofocus` recibe el foco inicial; si no, el primero.
 */
export function Dialog({ open, onClose, title, description, actions, size = 'md', alert = false, sheet = false, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Si el diálogo se desmonta abierto, se cierra antes de que salga del DOM: así el foco vuelve.
  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      role={alert ? 'alertdialog' : undefined}
      aria-labelledby={titleId}
      aria-describedby={description === undefined ? undefined : descriptionId}
      // Escape: se pide cerrar al dueño del estado en vez de cerrar el elemento por su cuenta.
      onCancel={(event) => {
        event.preventDefault();
        onClose?.();
      }}
      // Un cierre nativo que el dueño no ha pedido (Chrome cierra a la segunda Escape) se le comunica o se deshace.
      onClose={(event) => {
        const dialog = event.currentTarget;
        if (!open || dialog.open) return;
        // Sin `onClose` el diálogo es obligatorio: se reabre si el navegador lo cierra.
        if (onClose === undefined) dialog.showModal();
        else onClose();
      }}
      className={`m-auto max-h-[calc(100dvh-2rem)] max-w-none flex-col rounded-lg border border-line bg-raised p-0 text-ui shadow-[0_30px_80px_rgb(0_0_0/0.55)] backdrop:bg-[rgb(6_10_12/0.72)] open:flex ${WIDTH[size]} ${sheet ? SHEET_DIALOG : ''}`}
    >
      {open ? (
        <>
          {sheet && <span aria-hidden="true" className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-sm bg-white/[0.28] md:hidden" />}
          <div className={`flex items-start justify-between gap-4 px-6 ${sheet ? 'pt-3 max-md:px-4 md:pt-5.5' : 'pt-5.5'}`}>
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="font-serif text-[26px] leading-[1.15] font-medium text-title">
                {title}
              </h2>
              {description === undefined ? null : (
                <p id={descriptionId} className="mt-1 text-sm text-secondary">
                  {description}
                </p>
              )}
            </div>
            {onClose === undefined ? null : (
              <Button
                variant="ghost"
                size="sm"
                aria-label="Cerrar el diálogo"
                onClick={onClose}
                className={sheet ? 'max-md:size-11 max-md:rounded-full max-md:bg-raised-2' : ''}
              >
                <Icon name="close" size={20} />
              </Button>
            )}
          </div>
          <div className={`flex min-h-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto px-6 py-4 text-sm text-body ${sheet ? 'max-md:px-4' : ''}`}>{children}</div>
          {actions === undefined ? null : (
            <div
              className={`flex flex-wrap justify-end gap-2.5 border-t border-hairline px-6 pt-4 pb-5 ${
                sheet ? 'max-md:flex-col max-md:border-t-0 max-md:px-4 max-md:pt-1 max-md:[&>*]:h-12 max-md:[&>*]:rounded-full max-md:[&>*]:text-base max-md:[&>*]:font-semibold' : ''
              }`}
            >
              {actions}
            </div>
          )}
        </>
      ) : null}
    </dialog>
  );
}
