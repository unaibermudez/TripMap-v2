import { AttributionControl, MapLibreMap } from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import { worldStyle } from '@/components/WorldMap';
import { frameCamera } from '@/lib/worldMap';

export interface ProfileMapProps {
  /** `[lng, lat]` de cada viaje; no puede estar vacío. */
  points: number[][];
  onFail: () => void;
}

/** El mapa fijo de un perfil, con un punto por viaje: ni se mueve ni se pulsa, y la lista dice lo mismo. */
export function ProfileMap({ points, onFail }: ProfileMapProps) {
  const container = useRef<HTMLDivElement>(null);
  // Al refrescar el perfil llegan otros arrays con lo mismo: el mapa solo se rehace si cambian los puntos.
  const key = JSON.stringify(points);

  useEffect(() => {
    const element = container.current;
    if (element === null) return;
    const shown = JSON.parse(key) as number[][];
    const frame = () => frameCamera(shown, element.clientWidth, element.clientHeight);
    let map: MapLibreMap;
    try {
      if (document.createElement('canvas').getContext('webgl2') === null) throw new Error('sin WebGL');
      map = new MapLibreMap({
        container: element,
        style: worldStyle(),
        ...frame(),
        minZoom: -2,
        interactive: false,
        attributionControl: false,
        fadeDuration: 0,
        pixelRatio: Math.min(window.devicePixelRatio, 2),
      });
    } catch {
      onFail();
      return;
    }
    map.addControl(new AttributionControl({ compact: false }), 'bottom-right');
    // Decorativo: fuera del foco y de los lectores de pantalla. La atribución se queda.
    map.getCanvas().removeAttribute('tabindex');
    map.getCanvasContainer().setAttribute('aria-hidden', 'true');
    map.on('resize', () => map.jumpTo(frame()));
    map.on('load', () => {
      map.addSource('trips', {
        type: 'geojson',
        data: { type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: shown } },
      });
      map.addLayer({
        id: 'trips',
        type: 'circle',
        source: 'trips',
        paint: { 'circle-radius': 6, 'circle-color': '#8ecbff', 'circle-stroke-width': 2.5, 'circle-stroke-color': '#ffffff' },
      });
    });
    // El canvas no deja ver desde fuera dónde cae cada punto: se apunta en el contenedor.
    map.on('idle', () => {
      const center = map.getCenter().lng;
      element.dataset['points'] = JSON.stringify(
        shown.map(([lng = 0, lat = 0]) => {
          // La copia del mundo que está a la vista.
          const { x, y } = map.project([lng + 360 * Math.round((center - lng) / 360), lat]);
          return [Math.round(x), Math.round(y)];
        }),
      );
    });
    return () => map.remove();
  }, [key, onFail]);

  // MapLibre pone `position: relative` en su contenedor.
  return <div ref={container} data-testid="profile-canvas" className="size-full" />;
}
