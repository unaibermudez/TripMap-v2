import type { FeatureCollection, LineString, Point } from 'geojson';
import {
  AttributionControl,
  LngLatBounds,
  MapLibreMap,
  setWorkerUrl,
  type MapLayerMouseEvent,
} from 'maplibre-gl';
// MapLibre busca su worker con `new URL('./maplibre-gl-worker.mjs',
// import.meta.url)`. Una vez empaquetado, esa URL apunta al directorio del
// bundle, donde el fichero no está: sin worker no se procesa ningún tile y el
// mapa sale en blanco. `?worker&url` hace que Vite lo empaquete aparte y nos
// dé su URL, en desarrollo y en producción.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MapControls } from '@/components/MapControls';
import { type StopHover, StopTooltip } from '@/components/StopTooltip';
import { basemapById } from '@/lib/basemap';
import { cameraMove, neighbourZoom, type Flight, type Framing } from '@/lib/camera';
import {
  cameraPadding,
  focusZoom,
  isMobileWidth,
  overviewFitPadding,
  overviewMaxZoom,
  paddingDelta,
  type Padding,
  type Size,
} from '@/lib/layout';
import {
  legsCollection,
  stopIndexOf,
  stopsCollection,
  type LegProperties,
  type StopProperties,
} from '@/lib/mapData';
import {
  badgeImages,
  filtersFor,
  LAYER,
  MOBILE_LAYER,
  mobileState,
  mobileTripLayers,
  SOURCE_LEGS,
  SOURCE_STOPS,
  STOP_LAYER_IDS,
  tappedStop,
  tripLayers,
} from '@/lib/mapLayers';
import { legGeometries, tripBounds, type GeometryTable } from '@/lib/route';
import type { TripStore } from '@/lib/store';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

const FLY_DURATION_MS = 1500;

/**
 * Encuadra el viaje entero en el hueco que deja `padding`, sin acercarse más que
 * `overviewMaxZoom`. `fitBounds` suma su padding al de la cámara: se le pasa la diferencia.
 */
function fitTrip(
  map: MapLibreMap,
  bounds: LngLatBounds,
  padding: Padding,
  size: Size,
  animate: boolean,
): void {
  map.fitBounds(bounds, {
    padding: paddingDelta(overviewFitPadding(size, padding), map.getPadding()),
    maxZoom: overviewMaxZoom(size.width),
    ...(animate ? { duration: FLY_DURATION_MS } : { animate: false }),
  });
}

interface TripData {
  legs: FeatureCollection<LineString, LegProperties>;
  stops: FeatureCollection<Point, StopProperties>;
  chapterColors: string[];
}

/**
 * Deja sobre el style cargado las capas del modo que toca (móvil o escritorio)
 * y las pone al día con el store. El modo se decide aquí, una sola vez y con el
 * ancho que tiene el contenedor ahora: el `size` de React llega un paso por
 * detrás al cruzar los 768 px, y filtrar según él tocaba capas que no estaban.
 *
 * Se llama en cada `style.load` (el style nuevo llega sin nada de esto, §3.8) y
 * en cada cambio de parada, de vista o de tamaño.
 */
function syncTripLayers(
  map: MapLibreMap,
  store: TripStore,
  { legs, stops, chapterColors }: TripData,
): void {
  const { currentStopIndex, basemapId, isIntro, isOverview } = store.getState();
  const { palette } = basemapById(basemapId);
  const isMobile = isMobileWidth(map.getContainer().clientWidth);

  if (map.getSource(SOURCE_LEGS) === undefined) {
    map.addSource(SOURCE_LEGS, { type: 'geojson', data: legs });
    map.addSource(SOURCE_STOPS, { type: 'geojson', data: stops });
  }

  if (map.getLayer(isMobile ? MOBILE_LAYER.casing : LAYER.casing) === undefined) {
    for (const id of Object.values(isMobile ? LAYER : MOBILE_LAYER)) {
      if (map.getLayer(id) !== undefined) map.removeLayer(id);
    }
    if (isMobile) {
      for (const { id, image, pixelRatio } of badgeImages(chapterColors)) {
        if (!map.hasImage(id)) map.addImage(id, image, { pixelRatio });
      }
    }
    const layers = isMobile
      ? mobileTripLayers(palette, chapterColors, currentStopIndex, isOverview || isIntro)
      : tripLayers(palette, chapterColors, currentStopIndex, isIntro);
    for (const layer of layers) map.addLayer(layer);
    // Qué capas del viaje hay puestas: el canvas no lo deja ver desde fuera.
    map.getContainer().dataset.tripLayers = map
      .getLayersOrder()
      .filter((id) => id.startsWith('trip-'))
      .join(' ');
  }

  // Cambiar de parada solo mueve los filtros: los datos no se tocan. MapLibre
  // vuelve a teselar la source GeoJSON con cada filtro, de sobra rápido para
  // cientos de paradas.
  if (isMobile) {
    const { filters, dotRadius, sortKey } = mobileState(currentStopIndex, isOverview || isIntro);
    for (const [layerId, filter] of Object.entries(filters)) map.setFilter(layerId, filter);
    map.setPaintProperty(MOBILE_LAYER.dots, 'circle-radius', dotRadius);
    map.setLayoutProperty(MOBILE_LAYER.numbers, 'symbol-sort-key', sortKey);
  } else {
    for (const [layerId, filter] of Object.entries(filtersFor(currentStopIndex, isIntro))) {
      map.setFilter(layerId, filter);
    }
  }
}

setWorkerUrl(workerUrl);

interface MapViewProps {
  /** Rutas de carretera por parada de llegada. */
  geometries: GeometryTable;
  /** La placa del título, que lleva «Vista general» y necesita el encuadre del mapa. */
  renderTitle?: (onShowOverview: () => void) => ReactNode;
}

export function MapView({ geometries: roadGeometries, renderTitle }: MapViewProps) {
  const tripStore = useTripStoreApi();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  // El último encuadre. `null` antes del primero, que salta en vez de volar: no
  // hay nada de donde venir. Al cambiar de basemap el efecto vuelve a correr y,
  // con el mismo encuadre, no mueve la cámara ni deshace lo que el usuario haya
  // desplazado.
  const framing = useRef<Framing | null>(null);
  // El vuelo a una parada que está en marcha. Cambiar el padding con `jumpTo` lo
  // cortaría a medias; en su lugar se retoma hacia el mismo sitio.
  const flight = useRef<Flight | null>(null);
  const [isStyleReady, setStyleReady] = useState(false);
  const isStyleLoaded = useRef(false);
  // Tamaño del contenedor del mapa: decide si la interfaz es la de móvil y
  // cuánto tapan las placas (`cameraPadding`).
  const [size, setSize] = useState<Size | null>(null);
  const [hover, setHover] = useState<StopHover | null>(null);

  const trip = useTripStore((state) => state.trip);
  const currentStopIndex = useTripStore((state) => state.currentStopIndex);
  const basemapId = useTripStore((state) => state.basemapId);
  const isOverview = useTripStore((state) => state.isOverview);
  const isPanelOpen = useTripStore((state) => state.isPanelOpen);
  const isIntro = useTripStore((state) => state.isIntro);
  const tripSheet = useTripStore((state) => state.tripSheet);
  // Los días van bajo el buscador solo si hay más de uno (`MobileTopBar`).
  const hasDayChips = useTripStore((state) => new Set(state.trip.stops.map((stop) => stop.dayStart)).size > 1);
  // El style que tiene puesto el mapa. El constructor ya pone el primero, así
  // que la comparación evita un `setStyle` de más al montar.
  const appliedBasemapId = useRef(basemapId);

  const geometries = useMemo(() => legGeometries(trip, roadGeometries), [trip, roadGeometries]);
  const stops = useMemo(() => stopsCollection(trip), [trip]);
  const legs = useMemo(() => legsCollection(trip, geometries), [trip, geometries]);
  const chapterColors = useMemo(() => trip.chapters.map((chapter) => chapter.color), [trip]);
  const bounds = useMemo(() => {
    const [west, south, east, north] = tripBounds(trip, geometries);
    return new LngLatBounds([west, south], [east, north]);
  }, [trip, geometries]);

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;

    const first = trip.stops[0];
    const map = new MapLibreMap({
      container,
      style: basemapById(tripStore.getState().basemapId).style,
      center: first?.coords ?? [0, 0],
      zoom: 4.5,
      // Abajo a la izquierda, sobre el raíl o la hoja: lo coloca el CSS con las
      // variables del armazón (global.css).
      attributionControl: false,
      // Las flechas navegan por paradas (§3). El canvas las atiende antes que
      // nadie en cuanto tiene el foco, así que aquí se desactivan.
      keyboard: false,
      // El nombre del mapa para lectores de pantalla: MapLibre lo trae en inglés.
      locale: { 'Map.Title': 'Mapa' },
    });
    map.addControl(new AttributionControl({ compact: false }), 'bottom-left');
    mapRef.current = map;
    framing.current = null;

    const measure = () => setSize({ width: container.clientWidth, height: container.clientHeight });
    measure();
    map.on('resize', measure);
    // `flyTo` para el movimiento anterior antes de empezar, y eso también
    // dispara `moveend`: el destino se apunta después de llamarlo.
    map.on('moveend', () => {
      flight.current = null;
    });

    const onStopClick = (event: MapLayerMouseEvent) => {
      const index = stopIndexOf(event.features?.[0]?.properties);
      if (index !== null) tripStore.getState().goToStop(index);
    };
    const onStopEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const onStopMove = (event: MapLayerMouseEvent) => {
      const index = stopIndexOf(event.features?.[0]?.properties);
      setHover(index === null ? null : { index, x: event.point.x, y: event.point.y });
    };
    const onStopLeave = () => {
      map.getCanvas().style.cursor = '';
      setHover(null);
    };

    // Los listeners por capa se registran una sola vez, aunque sus capas todavía
    // no existan: van por id, así que sobreviven al cambio de style.
    const stopLayers = [...STOP_LAYER_IDS];
    map.on('click', stopLayers, onStopClick);
    map.on('mouseenter', stopLayers, onStopEnter);
    map.on('mousemove', stopLayers, onStopMove);
    map.on('mouseleave', stopLayers, onStopLeave);
    // En móvil no hay capa que escuchar: cuenta la parada más cercana al dedo.
    map.on('click', (event) => {
      if (!isMobileWidth(container.clientWidth)) return;
      const state = tripStore.getState();
      const index = tappedStop(
        event.point,
        trip.stops.map((stop) => map.project(stop.coords)),
        state.currentStopIndex,
      );
      if (index !== null) state.goToStop(index);
    });
    // Si el mapa se mueve, el punto se va de debajo del ratón.
    map.on('movestart', () => setHover(null));

    // `style.load` salta con el primer style y con cada uno que venga después.
    map.on('style.load', () => {
      isStyleLoaded.current = true;
      syncTripLayers(map, tripStore, { legs, stops, chapterColors });
      setStyleReady(true);
    });

    return () => {
      mapRef.current = null;
      isStyleLoaded.current = false;
      setStyleReady(false);
      // `remove` se lleva por delante los listeners y el contexto WebGL.
      map.remove();
      delete container.dataset.tripLayers;
    };
  }, [tripStore, trip, legs, stops, chapterColors]);

  useEffect(() => {
    const map = mapRef.current;
    if (map === null || basemapId === appliedBasemapId.current) return;
    appliedBasemapId.current = basemapId;

    // Sin `diff: false` MapLibre parchea el style anterior en vez de cargar el
    // nuevo entero: no dispara `style.load` y las capas del viaje se quedan
    // colgando de sources que ya no están.
    setStyleReady(false);
    isStyleLoaded.current = false;
    delete map.getContainer().dataset.tripLayers;
    map.setStyle(basemapById(basemapId).style, { diff: false });
  }, [basemapId]);

  // Solo para que el efecto vuelva a correr al girar el móvil o cruzar los
  // 768 px: las capas cambian, el style no.
  const isMobile = size !== null && isMobileWidth(size.width);

  useEffect(() => {
    const map = mapRef.current;
    // La ref y no `isStyleReady`: si en el mismo render cambia el basemap, el
    // efecto de arriba ya ha pedido el style nuevo y el estado aún no lo sabe.
    if (map === null || !isStyleLoaded.current) return;
    syncTripLayers(map, tripStore, { legs, stops, chapterColors });
  }, [isStyleReady, isMobile, currentStopIndex, isIntro, isOverview, tripStore, legs, stops, chapterColors]);

  // La cámara sigue al store: la parada activa, la vista general y lo que tapan
  // las placas en cada momento.
  useEffect(() => {
    const map = mapRef.current;
    const stop = trip.stops[currentStopIndex];
    if (map === null || !isStyleReady || size === null || stop === undefined) return;

    const padding = cameraPadding(size, { isOverview, isPanelOpen, isIntro, tripSheet, hasDayChips });
    const next = { stopIndex: currentStopIndex, isOverview, padding };
    const move = cameraMove({
      previous: framing.current,
      next,
      stopCoords: stop.coords,
      focusZoom: focusZoom(size.width),
      frameZoom: isMobileWidth(size.width)
        ? neighbourZoom(trip.stops, currentStopIndex, size, padding, focusZoom(size.width))
        : undefined,
      isScrubbing: tripStore.getState().isScrubbing,
      isMoving: map.isMoving(),
      flight: flight.current,
      zoom: map.getZoom(),
    });
    framing.current = next;

    switch (move.type) {
      case 'none':
        return;
      case 'fit':
        fitTrip(map, bounds, padding, size, move.animate);
        return;
      case 'fly':
        flyToStop(map, { center: move.center, zoom: move.zoom }, padding);
        return;
      case 'jump':
        map.jumpTo({ center: move.center, zoom: move.zoom, padding });
        return;
      case 'repad':
        map.jumpTo({ padding });
        return;
    }
  }, [isStyleReady, size, currentStopIndex, isOverview, isPanelOpen, isIntro, tripSheet, hasDayChips, trip, bounds]);

  const flyToStop = (map: MapLibreMap, target: Flight, padding?: Padding) => {
    map.flyTo({ ...target, ...(padding === undefined ? {} : { padding }), duration: FLY_DURATION_MS });
    flight.current = target;
  };

  // «Parada actual» saca de la vista general; si ya se está en la parada, vuelve
  // a ella por si el usuario ha desplazado el mapa. «Vista general», igual al
  // revés. El cambio de estado lo atiende el efecto de la cámara.
  const focusCurrentStop = () => {
    const state = tripStore.getState();
    if (state.isOverview) {
      state.exitOverview();
      return;
    }
    const map = mapRef.current;
    const stop = trip.stops[state.currentStopIndex];
    if (map === null || stop === undefined || size === null) return;
    const zoom = isMobileWidth(size.width)
      ? neighbourZoom(trip.stops, state.currentStopIndex, size, cameraPadding(size, { ...state, hasDayChips }), focusZoom(size.width))
      : focusZoom(size.width);
    flyToStop(map, { center: stop.coords, zoom });
  };

  const showOverview = () => {
    const state = tripStore.getState();
    if (!state.isOverview) {
      state.showOverview();
      return;
    }
    const map = mapRef.current;
    if (map === null || size === null) return;
    const padding = cameraPadding(size, { ...state, isOverview: true, hasDayChips });
    fitTrip(map, bounds, padding, size, true);
  };

  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="h-full w-full" />
      <StopTooltip hover={hover} />
      {renderTitle?.(showOverview)}
      <MapControls onFocusStop={focusCurrentStop} onShowOverview={showOverview} />
    </div>
  );
}
