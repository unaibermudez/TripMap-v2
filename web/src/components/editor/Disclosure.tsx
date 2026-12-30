import { useId, useState, type ReactNode } from 'react';
import { Icon } from '@/components/Icon';

interface DisclosureProps {
  label: string;
  /** Abierto al aparecer. */
  initiallyOpen?: boolean;
  /** Hay un error dentro: no puede quedarse plegado. */
  hasError?: boolean;
  className?: string;
  children: ReactNode;
}

/** Lo que casi nunca hace falta, plegado detrás de un texto. */
export function Disclosure({ label, initiallyOpen = false, hasError = false, className = 'font-semibold text-title', children }: DisclosureProps) {
  const id = useId();
  const [open, setOpen] = useState(initiallyOpen);
  // Un error lo abre y lo deja abierto: si dependiera del error, al corregirlo se plegaría con el foco dentro.
  if (hasError && !open) setOpen(true);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        className={`flex min-h-11 cursor-pointer items-center gap-1.5 self-start text-left hover:underline ${className}`}
      >
        {label}
        <span aria-hidden="true" className={`text-muted ${open ? 'rotate-90' : ''}`}>
          <Icon name="chevron" size={14} />
        </span>
      </button>
      <div id={id} className={open ? 'flex flex-col gap-3' : 'hidden'}>
        {children}
      </div>
    </>
  );
}
