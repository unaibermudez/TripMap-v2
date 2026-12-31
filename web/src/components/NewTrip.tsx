import { useEffect, useRef, type MouseEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useNewTrip } from '@/api/newTrip';
import { Button } from '@/components/Button';
import { TripLimitHint } from '@/components/TripLimitHint';
import { useAuth } from '@/lib/auth';
import { newTripTarget, type NewTripOrigin } from '@/lib/newTrip';
import { needsProfile } from '@/lib/profile';

/** El enlace directo de «Nuevo viaje»: vale en otra pestaña, y su loader crea y abre el viaje. */
export const NEW_TRIP = '/mis-viajes?nuevo=1';

/** Crea (o reutiliza) el viaje y abre su editor. */
export function useStartNewTrip(origin: NewTripOrigin): () => Promise<void> {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return async () => {
    // Sin @usuario no se crea nada todavía: su dirección pide antes el perfil.
    if (needsProfile(useAuth.getState().user)) return void (await navigate(NEW_TRIP));
    const id = await useNewTrip.getState().open(origin);
    if (id === null) return;
    const { to, state } = newTripTarget(id, pathname);
    await navigate(to, { state });
  };
}

/** Para los enlaces a `NEW_TRIP`: el clic normal se queda en la página, y ahí se explica si falla. */
export function useNewTripClick(): (event: MouseEvent) => void {
  const start = useStartNewTrip('header');
  return (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    void start();
  };
}

/** Por qué no se ha abierto el viaje al pulsar en la cabecera: bajo ella, hasta cerrarlo o cambiar de página. */
export function NewTripNotice() {
  const failure = useNewTrip((s) => s.failure);
  const clear = useNewTrip((s) => s.clear);
  const { pathname } = useLocation();
  const last = useRef(pathname);
  useEffect(() => {
    if (last.current === pathname) return;
    last.current = pathname;
    clear();
  }, [pathname, clear]);
  if (failure?.origin !== 'header') return null;
  return (
    <div className="fixed inset-x-3 top-16 z-40 flex items-center gap-3 rounded-lg border border-error/40 bg-raised p-3 shadow-[0_18px_40px_rgb(0_0_0/0.45)] sm:right-6 sm:left-auto sm:max-w-md">
      <div className="min-w-0 flex-1">
        <p role="alert" className="text-sm text-error">
          {failure.message}
        </p>
        {failure.tripLimit === true && <TripLimitHint />}
      </div>
      <Button type="button" variant="ghost" onClick={clear}>
        Cerrar
      </Button>
    </div>
  );
}
