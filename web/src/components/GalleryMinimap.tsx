import { AttributionControl, MapLibreMap } from 'maplibre-gl';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { basemapById, minimapStyle } from '@/lib/basemap';
import { formatCoords } from '@/lib/format';
import { isGalleryWide } from '@/lib/layout';
import { MINIMAP_ZOOM, minimapLayers, SOURCE_MINIMAP } from '@/lib/mapLayers';
import { minimapLabel } from '@/lib/panelText';
import { selectCurrentChapter, selectCurrentStop } from '@/lib/store';
import { useTripStore } from '@/components/TripStoreProvider';

function subscribeToResize(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

const isWideWindow = () => isGalleryWide(window.innerWidth, window.innerHeight);

/**
 * Dónde está la parada, abajo a la derecha de la galería (Galeria). Es un
 * segundo MapLibre, sin interacción: no se monta fuera de la disposición de
 * escritorio, porque ocultarlo con CSS no evitaría crear el contexto WebGL. Se
 * crea al abrir la galería y se quita al cerrarla, que se lleva el contexto.
 */
export function GalleryMinimap() {
  const isWide = useSyncExternalStore(subscribeToResize, isWideWindow, () => false);
  if (!isWide) return null;
  return <Minimap />;
}

function Minimap() {
  const stop = useTripStore(selectCurrentStop);
  const chapter = useTripStore(selectCurrentChapter);
  const basemapId = useTripStore((state) => state.basemapId);
  const containerRef = useRef<HTMLDivElement>(null);

  // Con la galería abierta (modal) no cambian ni la parada ni el basemap; si
  // cambiaran, el minimapa se haría de nuevo.
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;

    // El diálogo se abre en el efecto del padre, que corre después de este. Un
    // mapa creado aún a 0×0 se queda con la cámara descolocada al crecer (la
    // parada salía en la esquina): se crea en el siguiente frame, como
    // `revealThumb`, con el diálogo ya abierto.
    let map: MapLibreMap | null = null;
    const frame = requestAnimationFrame(() => {
      const basemap = basemapById(basemapId);
      const created = new MapLibreMap({
        container,
        style: minimapStyle(basemap),
        center: stop.coords,
        zoom: MINIMAP_ZOOM,
        interactive: false,
        keyboard: false,
        attributionControl: false,
        // El nombre del canvas, que MapLibre pone como región.
        locale: { 'Map.Title': minimapLabel(stop.name) },
      });
      // Abajo a la derecha: la esquina de abajo a la izquierda la coloca
      // global.css para el mapa grande. Sin `compact`, el texto se ve entero.
      created.addControl(new AttributionControl({ compact: false }), 'bottom-right');
      created.on('style.load', () => {
        created.addSource(SOURCE_MINIMAP, {
          type: 'geojson',
          data: { type: 'Point', coordinates: [...stop.coords] },
        });
        for (const layer of minimapLayers(basemap.palette, chapter.color)) created.addLayer(layer);
      });
      map = created;
    });

    // `remove` suelta el contexto WebGL; sin él, cada apertura dejaría uno.
    return () => {
      cancelAnimationFrame(frame);
      map?.remove();
    };
  }, [stop, chapter, basemapId]);

  return (
    <figure className="absolute right-6 bottom-6 m-0 flex w-[var(--minimap-w)] flex-col gap-2">
      {/* Con este alto queda por debajo del hueco de la foto en cualquier ventana. */}
      <div
        ref={containerRef}
        className="gallery-minimap h-[120px] w-[var(--minimap-w)] overflow-hidden rounded-[2px] border border-white/12"
      />
      {/* En dos líneas: en 240 px un nombre largo partía las coordenadas. */}
      <figcaption className="flex flex-col gap-0.5 font-mono text-[11px] leading-[normal] text-secondary">
        <span>{stop.name}</span>
        <span>{formatCoords(stop.coords)}</span>
      </figcaption>
    </figure>
  );
}
