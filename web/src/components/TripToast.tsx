import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';

const VISIBLE_MS = 7000;

export interface Toast {
  /** Cambia con cada aviso: empieza la cuenta de nuevo. */
  key: string;
  title: string;
  detail?: string;
  action: { label: string; to: string } | { label: string; onClick: (byKeyboard: boolean) => void };
  /** Quien ha llegado con el teclado recibe el foco en la acción, y mientras lo tenga el aviso no se va. */
  focus: boolean;
}

/** La píldora de abajo tras borrar o recuperar un viaje. La región `status` está siempre, para que se anuncie. */
export function TripToast({ toast, onExpire }: { toast: Toast | null; onExpire: () => void }) {
  return (
    <div role="status" className="pointer-events-none fixed inset-x-3 bottom-4 z-30 flex justify-center">
      {toast === null ? null : <Offer key={toast.key} toast={toast} onExpire={onExpire} />}
    </div>
  );
}

function Offer({ toast: { title, detail, action, focus }, onExpire }: { toast: Toast; onExpire: () => void }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = hovered || focused;
  const textId = useId();
  const actionRef = useRef<HTMLElement | null>(null);
  const expire = useRef(onExpire);
  expire.current = onExpire;
  useEffect(() => {
    if (focus) actionRef.current?.focus();
  }, [focus]);
  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(() => expire.current(), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [held]);

  const setRef = (node: HTMLElement | null) => {
    actionRef.current = node;
  };
  const actionClass = 'inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-full px-3 font-semibold text-accent no-underline hover:underline';

  return (
    <div
      className="pointer-events-auto flex min-h-13 max-w-full items-center justify-between gap-3 rounded-[28px] border border-line bg-basalt py-1 pr-2 pl-5 text-title shadow-[0_18px_40px_rgb(0_0_0/0.45)] max-md:w-full"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <p id={textId} className={detail === undefined ? 'min-w-0 py-1.5 font-semibold break-words' : 'min-w-0 py-1.5 text-sm break-words'}>
        <span className="block font-semibold">{title}</span>
        {detail === undefined ? null : <span className="block text-body">{detail}</span>}
      </p>
      {'to' in action ? (
        <Link ref={setRef} to={action.to} aria-describedby={textId} className={actionClass}>
          {action.label}
        </Link>
      ) : (
        // `detail === 0`: activado con el teclado (o con el lector de pantalla), no con el puntero.
        <button ref={setRef} type="button" aria-describedby={textId} className={actionClass} onClick={(event) => action.onClick(event.detail === 0)}>
          {action.label}
        </button>
      )}
    </div>
  );
}

/** El aviso de que un viaje ha vuelto: siempre privado, y los enlaces de antes no resucitan. */
export function restoredToast(trip: { id: string; title: string }, focus: boolean): Toast {
  return {
    key: `restored-${trip.id}`,
    title: `«${trip.title}», recuperado como privado.`,
    detail: 'Si lo tenías compartido, compártelo otra vez.',
    action: { label: 'Abrir', to: `/mis-viajes/${trip.id}/editar` },
    focus,
  };
}
