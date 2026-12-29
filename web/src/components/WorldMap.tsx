import { AttributionControl, MapLibreMap, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource, type PointLike } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { drawPhotos, drawTitle, loadMarkerFont, loadMarkerPhoto, MARKER_PIXEL_RATIO, type MarkerTrip } from '@/components/worldMarkers';
import { basemapById, minimapStyle, type StyleSpec } from '@/lib/basemap';
import type { PublicTrip } from '@/lib/publicTrips';
import { clusterRadius, MARKER, MAX_ZOOM, parseIconId, tripPoints, worldCamera, type Camera } from '@/lib/worldMap';

setWorkerUrl(workerUrl);

const SOURCE = 'trips';
const LAYER = 'trips';
/** Los rótulos van por debajo de las fotos: el mapa coloca antes las capas de arriba. */
const TITLES = 'trip-titles';

/** La cámara y la proyección sobreviven a ir a un viaje y volver; al recargar se empieza de cero. */
let remembered: (Camera & { globe: boolean }) | null = null;

/** El satélite sin topónimos, que a escala de mundo solo tapan las fotos, sobre un océano de fondo. */
export function worldStyle(): StyleSpec | string {
  const style = minimapStyle(basemapById('satellite'));
  if (typeof style === 'string') return style;
  return { ...style, layers: [{ id: 'ocean', type: 'background', paint: { 'background-color': '#0b2230' } }, ...style.layers] };
}

const iconImage = (selected: string | null): ExpressionSpecification => [
  'concat',
  ['case', ['==', ['get', 'slug'], selected ?? ''], 's:', 'p:'],
  ['coalesce', ['get', 'm'], ['get', 'slug']],
];

const titleImage: ExpressionSpecification = ['concat', 't:', ['coalesce', ['get', 'm'], ['get', 'slug']]];

export interface WorldMapProps {
  trips: readonly PublicTrip[];
  phone: boolean;
  /** El viaje con la tarjeta abierta, que se marca. */
  selected: string | null;
  /** Lo que se ha pulsado: un viaje, varios que no se pueden separar o nada (`[]`). */
  onPick: (slugs: string[]) => void;
  onFail: () => void;
  /** Con la tarjeta del móvil abierta, los botones estorban. */
  hideControls: boolean;
}

const BUTTON = 'flex size-12 cursor-pointer items-center justify-center rounded-full border border-line bg-plate text-ui shadow-[0_4px_16px_rgb(0_0_0/0.35)] hover:text-title';

/** El mapa del mundo de la portada, con los viajes dibujados dentro (una capa de símbolos). */
export function WorldMap(props: WorldMapProps) {
  const { trips, phone, selected, hideControls } = props;
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const [globe, setGlobe] = useState(() => remembered?.globe ?? false);
  const data = useMemo(() => tripPoints(trips), [trips]);
  // Lo que usan los manejadores del mapa, que se ponen una sola vez.
  const latest = useRef({ ...props, globe });
  useEffect(() => {
    latest.current = { ...props, globe };
  });

  useEffect(() => {
    const element = container.current;
    if (element === null) return;
    const start = remembered ?? worldCamera(element.clientWidth, element.clientHeight, latest.current.phone, false);
    let map: MapLibreMap;
    try {
      // MapLibre necesita WebGL 2: sin él hay que saberlo antes de dejar un hueco en negro.
      if (document.createElement('canvas').getContext('webgl2') === null) throw new Error('sin WebGL');
      map = new MapLibreMap({
        container: element,
        style: worldStyle(),
        center: start.center,
        zoom: start.zoom,
        minZoom: 0.4,
        maxZoom: MAX_ZOOM,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        fadeDuration: 0,
        // Con densidad 3 se pintan más del doble de píxeles sin que se note.
        pixelRatio: Math.min(window.devicePixelRatio, 2),
        locale: { 'Map.Title': 'Mapa de los viajes' },
      });
    } catch {
      latest.current.onFail();
      return;
    }
    mapRef.current = map;
    map.addControl(new AttributionControl({ compact: false }), latest.current.phone ? 'bottom-left' : 'bottom-right');
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();

    let removed = false;
    const abort = new AbortController();
    /** Los iconos de grupo dibujados, para soltar los que ya no salen. */
    const groupIcons = new Set<string>();
    const photos = new Map<string, ImageBitmap | null>();
    const requests = new Map<string, Promise<void>>();
    const loadPhoto = (trip: PublicTrip): Promise<void> => {
      let request = requests.get(trip.slug);
      if (request === undefined) {
        request = loadMarkerPhoto(trip, abort.signal).then((photo) => void photos.set(trip.slug, photo));
        requests.set(trip.slug, request);
      }
      return request;
    };
    const font = loadMarkerFont();
    // Solo se piden las fotos de lo que se llega a pintar: tres por grupo como mucho.
    map.setMissingStyleImageResolver(async (id) => {
      const icon = parseIconId(id);
      if (icon === null) return;
      await font;
      if (removed) return;
      const shown = icon.slugs
        .slice(0, MARKER.photos)
        .flatMap((slug) => latest.current.trips.find((trip) => trip.slug === slug) ?? []);
      const markers = (): MarkerTrip[] => shown.map((trip) => ({ trip, photo: photos.get(trip.slug) }));
      const image = icon.label
        ? drawTitle(shown[0]?.title ?? '', icon.slugs.length)
        : drawPhotos(markers(), icon.slugs.length, icon.selected);
      if (image === null || map.hasImage(id)) return;
      map.addImage(id, image, { pixelRatio: MARKER_PIXEL_RATIO });
      if (icon.slugs.length > 1) groupIcons.add(id);
      if (icon.label) return;
      // El hueco sale ya y las fotos, cuando lleguen.
      void Promise.all(shown.map(loadPhoto)).then(() => {
        if (removed || !map.hasImage(id)) return;
        const complete = drawPhotos(markers(), icon.slugs.length, icon.selected);
        if (complete === null) return;
        map.updateImage(id, complete);
        // Con el mapa quieto, cambiar la imagen no lo vuelve a pintar.
        map.triggerRepaint();
      });
    });

    /** Cada acercamiento hace grupos nuevos: los iconos de los que ya no están se sueltan. */
    const dropUnusedIcons = () => {
      const used = new Set(map.querySourceFeatures(SOURCE).map((feature) => String(feature.properties?.['m'] ?? '')));
      for (const id of groupIcons) {
        if (used.has(id.slice(2))) continue;
        if (map.hasImage(id)) map.removeImage(id);
        groupIcons.delete(id);
      }
    };

    const at = (point: { x: number; y: number }) => {
      const box: [PointLike, PointLike] = [[point.x - 4, point.y - 4], [point.x + 4, point.y + 4]];
      return map.getLayer(LAYER) === undefined ? undefined : map.queryRenderedFeatures(box, { layers: [LAYER, TITLES] })[0];
    };

    map.on('load', () => {
      const { trips: current, phone: small, globe: round, selected: chosen } = latest.current;
      map.addSource(SOURCE, {
        type: 'geojson',
        data: tripPoints(current),
        cluster: true,
        clusterMaxZoom: MAX_ZOOM,
        clusterRadius: clusterRadius(small, round),
        clusterProperties: { m: ['concat', ['concat', ['get', 'slug'], ',']] },
      });
      map.addLayer({
        id: TITLES,
        type: 'symbol',
        source: SOURCE,
        layout: {
          'icon-image': titleImage,
          'icon-anchor': 'top',
          // Justo por debajo del hueco de las fotos, para no chocar con las suyas.
          'icon-offset': [0, MARKER.centerY + 1],
          'icon-padding': 0,
          // Si no caben todos, antes los grupos.
          'symbol-sort-key': ['-', 0, ['coalesce', ['get', 'point_count'], 1]],
        },
      });
      map.addLayer({
        id: LAYER,
        type: 'symbol',
        source: SOURCE,
        layout: {
          'icon-image': iconImage(chosen),
          // Las fotos salen siempre, pero ocupan sitio: un rótulo que las pisaría no se pinta.
          'icon-allow-overlap': true,
          'icon-padding': 0,
        },
      });
      setReady(true);
    });

    map.on('click', (event) => {
      const feature = at(event.point);
      if (feature === undefined || feature.geometry.type !== 'Point') {
        latest.current.onPick([]);
        return;
      }
      const properties = feature.properties as { slug?: string; cluster_id?: number; point_count?: number };
      if (properties.cluster_id === undefined) {
        if (properties.slug !== undefined) latest.current.onPick([properties.slug]);
        return;
      }
      const source = map.getSource<GeoJSONSource>(SOURCE);
      if (source === undefined) return;
      const [lng = 0, lat = 0] = feature.geometry.coordinates;
      const id = properties.cluster_id;
      void source.getClusterExpansionZoom(id).then(async (zoom) => {
        // Si ni al máximo se separan (o ya se está ahí), se ofrecen en una lista.
        if (zoom > MAX_ZOOM || map.getZoom() >= MAX_ZOOM - 0.01) {
          const leaves = await source.getClusterLeaves(id, properties.point_count ?? 100, 0);
          latest.current.onPick(leaves.map((leaf) => String(leaf.properties?.['slug'])));
        } else {
          latest.current.onPick([]);
          map.easeTo({ center: [lng, lat], zoom: Math.min(zoom + 0.4, MAX_ZOOM), duration: 600 });
        }
      });
    });

    let hovering = false;
    map.on('mousemove', (event) => {
      if (map.isMoving()) return;
      const over = at(event.point) !== undefined;
      if (over === hovering) return;
      hovering = over;
      map.getCanvas().style.cursor = over ? 'pointer' : '';
    });

    // El canvas no deja ver desde fuera qué hay pintado ni dónde: se apunta en el contenedor.
    map.on('idle', () => {
      if (map.getLayer(LAYER) === undefined) return;
      dropUnusedIcons();
      const seen = new Map<string, { slugs: string[]; x: number; y: number }>();
      for (const feature of map.queryRenderedFeatures({ layers: [LAYER] })) {
        if (feature.geometry.type !== 'Point') continue;
        const properties = feature.properties as { slug?: string; m?: string };
        const slugs = (properties.m ?? `${properties.slug},`).split(',').filter((slug) => slug !== '').sort();
        const [lng = 0, lat = 0] = feature.geometry.coordinates;
        const { x, y } = map.project([lng, lat]);
        seen.set(slugs.join(), { slugs, x: Math.round(x), y: Math.round(y) });
      }
      element.dataset['markers'] = JSON.stringify([...seen.values()]);
      element.dataset['zoom'] = map.getZoom().toFixed(2);
    });

    return () => {
      removed = true;
      abort.abort();
      for (const photo of photos.values()) photo?.close();
      const { lng, lat } = map.getCenter();
      remembered = { center: [lng, lat], zoom: map.getZoom(), globe: latest.current.globe };
      mapRef.current = null;
      map.remove();
      setReady(false);
    };
  }, []);

  useEffect(() => {
    mapRef.current?.getSource<GeoJSONSource>(SOURCE)?.setData(data);
  }, [data, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || map === null) return;
    map.setProjection({ type: globe ? 'globe' : 'mercator' });
    // Sin `cluster: true`, `setClusterOptions` apaga la agrupación.
    void map.getSource<GeoJSONSource>(SOURCE)?.setClusterOptions({ cluster: true, clusterMaxZoom: MAX_ZOOM, clusterRadius: clusterRadius(phone, globe) });
  }, [globe, phone, ready]);

  useEffect(() => {
    if (ready) mapRef.current?.setLayoutProperty(LAYER, 'icon-image', iconImage(selected));
  }, [selected, ready]);

  const toggleGlobe = () => {
    const map = mapRef.current;
    const element = container.current;
    if (map === null || element === null) return;
    setGlobe(!globe);
    // Cada proyección tiene su encuadre del mundo.
    map.easeTo({ ...worldCamera(element.clientWidth, element.clientHeight, phone, !globe), duration: 600 });
  };

  return (
    <div data-testid="world-map" data-projection={globe ? 'globe' : 'mercator'} className="world-map absolute inset-0 bg-[#0d1316]">
      {/* MapLibre pone `position: relative` en su contenedor: el hueco lo da el de fuera. */}
      <div ref={container} data-testid="world-canvas" className="size-full" />
      {hideControls ? null : (
        <>
          <button
            type="button"
            aria-label="Globo"
            aria-pressed={globe}
            title={globe ? 'Ver en plano' : 'Ver en globo'}
            onClick={toggleGlobe}
            className={`${BUTTON} absolute right-3 bottom-[calc(4rem+env(safe-area-inset-bottom))] md:right-auto md:bottom-4 md:left-4`}
          >
            <Icon name={globe ? 'map' : 'globe'} size={22} />
          </button>
          {phone ? null : (
            <div className="absolute right-4 bottom-12 flex w-12 flex-col overflow-hidden rounded-full border border-line bg-plate text-ui shadow-[0_4px_16px_rgb(0_0_0/0.35)]">
              <button type="button" aria-label="Acercar" onClick={() => mapRef.current?.zoomIn()} className="h-12 cursor-pointer text-xl hover:text-title">
                +
              </button>
              <button type="button" aria-label="Alejar" onClick={() => mapRef.current?.zoomOut()} className="h-12 cursor-pointer border-t border-hairline text-xl hover:text-title">
                −
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
