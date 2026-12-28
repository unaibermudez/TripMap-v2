import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { mapView, type Insets } from '@/lib/catalogCover';
import type { HomeTrip } from '@/lib/home';

/** Un cambio de tamaño pequeño (las barras del móvil) no vuelve a pedir la imagen. */
const SIZE_STEP = 8;
/** Más allá, la imagen pesa mucho más y casi no se nota. */
const MAX_DENSITY = 1.25;

function useBoxSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const snap = (value: number) => Math.ceil(value / SIZE_STEP) * SIZE_STEP;
    const observer = new ResizeObserver(() => {
      const [width, height] = [snap(element.clientWidth), snap(element.clientHeight)];
      setSize((old) => (old?.width === width && old.height === height ? old : { width, height }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, size };
}

/**
 * El mapa de la portada: el satélite de la zona del viaje elegido con su ruta y sus paradas. No se
 * arrastra, así que entero es un enlace al viaje; para el teclado y el lector ya está «Abrir el viaje».
 */
export function HomeMap({ trip, insets }: { trip: HomeTrip | null; insets: Insets }) {
  const { ref, size } = useBoxSize();
  const view =
    trip === null || size === null
      ? null
      : mapView(trip.entry.route ?? [], trip.entry.trace, size.width, size.height, insets, Math.min(window.devicePixelRatio, MAX_DENSITY));

  return (
    <div ref={ref} className="absolute inset-0 overflow-hidden bg-raised">
      {view === null || trip === null || size === null ? null : (
        <>
          <Link to={`/t/${trip.entry.slug}`} tabIndex={-1} aria-hidden="true" data-testid="home-map" data-slug={trip.entry.slug} className="block size-full">
            {/* Con `key`, la imagen del viaje anterior no se queda debajo de la ruta nueva. */}
            <img key={view.imageUrl} src={view.imageUrl} alt="" fetchPriority="high" className="absolute inset-0 size-full object-cover" />
            <svg viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="xMidYMid slice" className={`absolute inset-0 size-full ${trip.kind === 'journey' ? 'text-accent' : 'text-warn'}`}>
              <g fill="none" strokeLinecap="round" strokeLinejoin="round">
                <path d={view.d} className="stroke-basalt" strokeOpacity={0.8} strokeWidth={7} />
                <path d={view.d} data-testid="home-route" stroke="currentColor" strokeWidth={3.5} />
              </g>
              {view.stops.map(([x, y], index) => (
                <circle key={index} cx={x} cy={y} r={5} fill="currentColor" stroke="white" strokeWidth={2} />
              ))}
              {view.stops[0] === undefined ? null : <circle cx={view.stops[0][0]} cy={view.stops[0][1]} r={8} className="fill-title stroke-basalt" strokeWidth={2} />}
            </svg>
          </Link>
          <p className="pointer-events-none absolute right-2 bottom-2 max-w-[calc(100%-1rem)] bg-basalt/70 px-1.5 py-0.5 text-[10px] text-secondary-strong max-md:right-auto max-md:bottom-[26px] max-md:left-2 max-md:max-w-[300px]">
            Imágenes: Esri, Maxar, Earthstar Geographics y la comunidad de usuarios SIG
          </p>
        </>
      )}
    </div>
  );
}
