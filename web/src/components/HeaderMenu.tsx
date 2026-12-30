import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation, type LinkProps } from 'react-router';
import { menuKeyTarget } from '@/lib/menuKeys';

const ITEM =
  'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-sm px-2.5 text-left text-sm text-ui no-underline hover:bg-white/5 focus-visible:bg-white/10 focus-visible:outline-none aria-[current=page]:bg-white/5 [&>svg]:text-muted';

export function MenuLink(props: LinkProps) {
  return <Link role="menuitem" tabIndex={-1} {...props} className={`${ITEM} ${props.className ?? ''}`} />;
}

export function MenuAction({ className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" role="menuitem" tabIndex={-1} {...rest} className={`${ITEM} ${className ?? ''}`} />;
}

export function MenuSeparator({ className }: { className?: string }) {
  return <div role="separator" className={`my-1.5 h-px bg-hairline ${className ?? ''}`} />;
}

interface HeaderMenuProps {
  /** Contenido del botón que abre el menú. */
  button: ReactNode;
  buttonLabel: string;
  buttonClassName: string;
  /** Texto fijo encima de las entradas (no es una entrada). */
  heading?: ReactNode;
  /** Las entradas: `MenuLink`, `MenuAction` y `MenuSeparator`. */
  children: ReactNode;
  className?: string;
  /** Con qué borde del botón se alinea el menú; por defecto, el derecho. */
  align?: 'left' | 'right';
  menuClassName?: string;
  /** Lo saca a la capa superior, para que no lo recorte la fila o la hoja en la que está el botón. */
  floating?: boolean;
  buttonDescribedBy?: string | undefined;
}

/**
 * Botón con un menú desplegable accesible: `menu`/`menuitem`, foco a la primera entrada al abrir y de
 * vuelta al botón al cerrar con Escape o al elegir una; se cierra al hacer clic fuera y al navegar.
 */
export function HeaderMenu({ button, buttonLabel, buttonClassName, heading, children, className, align = 'right', menuClassName = '', floating = false, buttonDescribedBy }: HeaderMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const id = useId();
  const { key: locationKey } = useLocation();

  // Las entradas ocultas por el ancho (`sm:hidden`) no cuentan para el foco.
  const items = (): HTMLElement[] =>
    Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []).filter((item) => item.getClientRects().length > 0);

  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  };

  // Flotante: debajo del botón, o encima si abajo no cabe, y siempre dentro de la pantalla. Va antes de
  // dar el foco a la primera entrada, porque hasta que no se muestra no lo admite.
  useLayoutEffect(() => {
    const box = popup.current;
    if (!floating || !open || box === null) return;
    box.showPopover?.();
    const place = () => {
      const anchor = trigger.current?.getBoundingClientRect();
      if (anchor === undefined) return;
      const { offsetWidth: width, offsetHeight: height } = box;
      const below = anchor.bottom + 6;
      const left = align === 'left' ? anchor.left : anchor.right - width;
      box.style.top = `${below + height > window.innerHeight ? anchor.top - height - 6 : below}px`;
      box.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, floating, align]);

  useEffect(() => {
    if (open) items()[0]?.focus();
  }, [open]);

  useEffect(() => {
    setOpen(false);
  }, [locationKey]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const onMenuKeyDown = (event: KeyboardEvent) => {
    const list = items();
    const target = menuKeyTarget(event.key, list.indexOf(document.activeElement as HTMLElement), list.length);
    if (target === null) return;
    if (target === 'close') {
      // Con Tab el foco sigue su camino desde el botón; con Escape se queda en él.
      if (event.key === 'Escape') event.preventDefault();
      close(true);
      return;
    }
    event.preventDefault();
    list[target]?.focus();
  };

  return (
    <div ref={root} className={`relative ${className ?? ''}`}>
      <button
        ref={trigger}
        type="button"
        aria-label={buttonLabel}
        aria-describedby={buttonDescribedBy}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className={buttonClassName}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {button}
      </button>
      {open ? (
        <div
          ref={popup}
          id={id}
          popover={floating ? 'manual' : undefined}
          className={`${floating ? 'fixed inset-auto m-0 text-inherit' : `absolute top-[calc(100%+6px)] ${align === 'left' ? 'left-0' : 'right-0'}`} ${menuClassName} z-30 w-62 max-w-[calc(100vw-1rem)] rounded-lg border border-line bg-raised p-1.5 shadow-[0_18px_40px_rgb(0_0_0/0.45)]`}
          onKeyDown={onMenuKeyDown}
          onClick={(event) => {
            if (event.target instanceof Element && event.target.closest('[role="menuitem"]') !== null) close(true);
          }}
        >
          {heading === undefined ? null : <div className="px-2.5 pt-2 pb-2.5">{heading}</div>}
          {heading === undefined ? null : <div aria-hidden="true" className="mb-1.5 h-px bg-hairline" />}
          <div ref={menu} role="menu" aria-label={buttonLabel}>
            {children}
          </div>
        </div>
      ) : null}
    </div>
  );
}
