import type { FeatureCollection, LineString, Point } from 'geojson';
import {
  type AJAXError,
  AttributionControl,
  type GeoJSONSource,
  LngLatBounds,
  MapLibreMap,
  setWorkerUrl,
  } from 'maplibre-gl';
// MapLibre busca su worker con `new URL('./maplibre-gl-worker.mjs',
// import.meta.url)`. Una vez empaquetado, esa URL apunta al directorio del
// bundle, donde el fichero no está: sin worker no se procesa ningún tile y el
// mapa sale en blanco. `?worker&url` hace que Vite lo empaquete aparte y nos
// dé su URL, en desarrollo y en producción.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MapControls } from '@/components/MapControls';
import { ARRIVAL_FLIGHT_MS, easeInOutCubic } from '@/lib/arrival';
import { cumulativeLengths, drawnRoute, END_DRAW_MS, END_ZOOM_MS, isEndingPlaying, lastPhoto } from '@/lib/ending';
import { type StopHover, StopTooltip } from '@/components/StopTooltip';
import { basemapById } from '@/lib/basemap';
import { cameraMove, isFramed, keptAnchor, neighbourZoom, zoomEdges, type Flight, type Framing } from '@/lib/camera';
import {
  cameraPadding,
  cardPhotoHeight,
  endSheetHeight,
  focusZoom,
  isMobileWidth,
  OVERVIEW_MAX_ZOOM,
  overviewFitPadding,
  paddingDelta,
  type Padding,
  type Size,
} from '@/lib/layout';
import {
  legsCollection,
  stopsCollection,
  type LegProperties,
  type StopProperties,
} from '@/lib/mapData';
import {
  arrivingLayers,
  badgeImages,
  drawnFilters,
  LAYER,
  SOURCE_ARRIVING,
  SOURCE_LEGS,
  SOURCE_STOPS,
  tappedStop,
  tripLayers,
  tripState,
} from '@/lib/mapLayers';
import { cutLine, legGeometries, tripBounds, type GeometryTable } from '@/lib/route';
import type { TripStore } from '@/lib/store';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

/** Lo que tarda la cámara en acompañar a la hoja del móvil (como su transición, en global.css). */
const SHEET_SETTLE_MS = 200;

/**
 * El viaje entero en el hueco que deja `padding`, sin acercarse más que
 * `OVERVIEW_MAX_ZOOM`. MapLibre suma este padding al de la cámara: va la diferencia.
 */
const fitOptions = (map: MapLibreMap, padding: Padding, size: Size) => ({
  padding: paddingDelta(overviewFitPadding(size, padding), map.getPadding()),
  maxZoom: OVERVIEW_MAX_ZOOM,
});

function fitTrip(
  map: MapLibreMap,
  bounds: LngLatBounds,
  padding: Padding,
  size: Size,
  animate: boolean,
  duration = ARRIVAL_FLIGHT_MS,
): void {
  map.fitBounds(bounds, {
    ...fitOptions(map, padding, size),
    ...(animate ? { duration } : { animate: false }),
  });
}

interface TripData {
  legs: FeatureCollection<LineString, LegProperties>;
  stops: FeatureCollection<Point, StopProperties>;
  chapterColors: string[];
}

/**
 * Deja sobre el style cargado las capas del viaje y las pone al día con el
 * store. Se llama en cada `style.load` (el style nuevo llega sin nada de esto,
 * §3.8) y en cada cambio de parada o de vista.
 */
function syncTripLayers(
  map: MapLibreMap,
  store: TripStore,
  { legs, stops, chapterColors }: TripData,
): void {
  const { currentStopIndex, basemapId, isIntro, isOverview, ending, arrival, stopStep } = store.getState();
  const summary = isOverview || isIntro;
  // En escritorio la vista general también numera: hay sitio. Con el ancho del
  // contenedor de ahora, que el `size` de React llega un paso por detrás.
  // Al final del viaje quedan los puntos solos.
  const numbered = !isMobileWidth(map.getContainer().clientWidth) && ending === null;

  if (map.getSource(SOURCE_LEGS) === undefined) {
    map.addSource(SOURCE_LEGS, { type: 'geojson', data: legs });
    map.addSource(SOURCE_STOPS, { type: 'geojson', data: stops });
    map.addSource(SOURCE_ARRIVING, { type: 'geojson', data: EMPTY_LINE });
  }

  if (map.getLayer(LAYER.casing) === undefined) {
    for (const { id, image, pixelRatio } of badgeImages(chapterColors)) {
      if (!map.hasImage(id)) map.addImage(id, image, { pixelRatio });
    }
    const { palette } = basemapById(basemapId);
    for (const layer of tripLayers(palette, chapterColors, currentStopIndex, summary, numbered)) map.addLayer(layer);
    // Encima de los puntos del tramo pendiente y debajo de las paradas.
    for (const layer of arrivingLayers(palette, chapterColors)) map.addLayer(layer, LAYER.dots);
    // Qué capas del viaje hay puestas: el canvas no lo deja ver desde fuera.
    map.getContainer().dataset.tripLayers = map
      .getLayersOrder()
      .filter((id) => id.startsWith('trip-'))
      .join(' ');
  }

  // Cambiar de parada solo mueve los filtros: los datos no se tocan. MapLibre
  // vuelve a teselar la source GeoJSON con cada filtro, de sobra rápido para
  // cientos de paradas.
  const travel = { travelling: arrival === 'travelling', drawing: stopStep === 1 };
  const { filters, dotRadius, sortKey } = tripState(currentStopIndex, summary, numbered, travel);
  for (const [layerId, filter] of Object.entries(filters)) map.setFilter(layerId, filter);
  map.setPaintProperty(LAYER.dots, 'circle-radius', dotRadius);
  map.setLayoutProperty(LAYER.numbers, 'symbol-sort-key', sortKey);
}

const EMPTY_LINE = { type: 'FeatureCollection' as const, features: [] };

setWorkerUrl(workerUrl);

interface MapViewProps {
  /** Rutas de carretera por parada de llegada. */
  geometries: GeometryTable;
  /** La ficha del viaje tiene fila de acciones bajo el botón principal (`cameraPadding`). */
  hasActionRow: boolean;
  /** Cuántos botones de salida tiene el cierre del viaje: de eso depende su hoja. */
  endExits: number;
}

export function MapView({ geometries: roadGeometries, hasActionRow, endExits }: MapViewProps) {
  const tripStore = useTripStoreApi();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  // El último encuadre. `null` antes del primero, que salta en vez de volar: no
  // hay nada de donde venir. Al cambiar de basemap el efecto vuelve a correr y,
  // con el mismo encuadre, no mueve la cámara ni deshace lo que el usuario haya
  // desplazado.
  const framing = useRef<Framing | null>(null);
  // Cómo estaban el panel y la ventana en el último encuadre.
  const wasPanelFolded = useRef(false);
  const framedSize = useRef<Size | null>(null);
  // El padding del que sale el zoom: el de la tarjeta sin crecer.
  const zoomPadding = useRef<Padding | null>(null);
  // El vuelo a una parada que está en marcha. Cambiar el padding con `jumpTo` lo
  // cortaría a medias; en su lugar se retoma hacia el mismo sitio.
  const flight = useRef<Flight | null>(null);
  const [isStyleReady, setStyleReady] = useState(false);
  const isStyleLoaded = useRef(false);
  // Tamaño del contenedor del mapa: decide si la interfaz es la de móvil y
  // cuánto tapan las placas (`cameraPadding`).
  const [size, setSize] = useState<Size | null>(null);
  const [hover, setHover] = useState<StopHover | null>(null);
  const [edges, setEdges] = useState({ atMin: false, atMax: false });

  const trip = useTripStore((state) => state.trip);
  const currentStopIndex = useTripStore((state) => state.currentStopIndex);
  const basemapId = useTripStore((state) => state.basemapId);
  const isOverview = useTripStore((state) => state.isOverview);
  const isPanelOpen = useTripStore((state) => state.isPanelOpen);
  const isPanelFolded = useTripStore((state) => state.isPanelFolded);
  const isIntro = useTripStore((state) => state.isIntro);
  const framingRequest = useTripStore((state) => state.framingRequest);
  const arrival = useTripStore((state) => state.arrival);
  const ending = useTripStore((state) => state.ending);
  const isEnding = ending !== null;
  const stopStep = useTripStore((state) => state.stopStep);
  const isTravelling = arrival === 'travelling';
  const tripSheet = useTripStore((state) => state.tripSheet);
  // Los días van bajo el buscador solo si hay más de uno (`MobileTopBar`).
  const hasDayChips = useTripStore((state) => new Set(state.trip.stops.map((stop) => stop.dayStart)).size > 1);
  // El style que tiene puesto el mapa. El constructor ya pone el primero, así
  // que la comparación evita un `setStyle` de más al montar.
  const appliedBasemapId = useRef(basemapId);

  const geometries = useMemo(() => legGeometries(trip, roadGeometries), [trip, roadGeometries]);
  const stops = useMemo(() => stopsCollection(trip), [trip]);
  const legs = useMemo(() => legsCollection(trip, geometries), [trip, geometries]);
  const lengths = useMemo(() => cumulativeLengths(geometries), [geometries]);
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
      // Abajo a la izquierda, junto al panel o sobre la hoja: lo coloca el CSS con las
      // variables del armazón (global.css).
      attributionControl: false,
      // Las flechas navegan por paradas (§3). El canvas las atiende antes que
      // nadie en cuanto tiene el foco, así que aquí se desactivan.
      keyboard: false,
      // El nombre del mapa para lectores de pantalla: MapLibre lo trae en inglés.
      locale: { 'Map.Title': 'Mapa' },
    });
    map.addControl(new AttributionControl({ compact: false }), 'bottom-left');
    // Con el foco en el mapa, arriba y abajo lo mueven a él y no al panel.
    map.getCanvas().addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      map.panBy([0, event.key === 'ArrowUp' ? -100 : 100], {}, { originalEvent: event });
    });
    mapRef.current = map;
    framing.current = null;

    const measure = () => setSize({ width: container.clientWidth, height: container.clientHeight });
    measure();
    map.on('resize', measure);
    const measureZoom = () => {
      const next = zoomEdges(map.getZoom(), map.getMinZoom(), map.getMaxZoom(), container.clientHeight);
      setEdges((previous) => (previous.atMin === next.atMin && previous.atMax === next.atMax ? previous : next));
    };
    map.on('zoom', measureZoom);
    map.on('resize', measureZoom);
    // `flyTo` para el movimiento anterior antes de empezar, y eso también
    // dispara `moveend`: el destino se apunta después de llamarlo.
    map.on('moveend', (event) => {
      flight.current = null;
      // Solo lo que mueve la persona lleva el evento que lo ha causado: ni
      // nuestros encuadres ni un giro del móvil sacan «Centrar».
      if (event.originalEvent !== undefined) tripStore.getState().setMapMoved(!isStillFramed());
    });

    const isStillFramed = (): boolean => {
      const last = framing.current;
      const stop = last === null ? undefined : trip.stops[last.stopIndex];
      if (last === null || stop === undefined) return true;
      const size = { width: container.clientWidth, height: container.clientHeight };
      // `fitBounds` no cambia el padding de la cámara: en la vista general el
      // centro está donde diga el que tiene, no el del encuadre.
      const padding = last.isOverview ? { top: 0, right: 0, bottom: 0, left: 0, ...map.getPadding() } : last.padding;
      const target = last.isOverview
        ? map.cameraForBounds(bounds, fitOptions(map, last.padding, size))
        : { center: stop.coords, zoom: neighbourZoom(trip.stops, last.stopIndex, size, zoomPadding.current ?? last.padding, focusZoom(size.width)) };
      if (target?.center === undefined || target.zoom === undefined) return true;
      return isFramed(map.project(target.center), size, padding, map.getZoom(), target.zoom);
    };

    // No hay capa que escuchar: cuenta la parada más cercana al dedo o al ratón.
    const stopAt = (point: { x: number; y: number }) =>
      tappedStop(
        point,
        trip.stops.map((stop) => map.project(stop.coords)),
        tripStore.getState().currentStopIndex,
      );
    const leaveStop = () => {
      map.getCanvas().style.cursor = '';
      setHover(null);
    };
    map.on('click', (event) => {
      const index = stopAt(event.point);
      // Un toque en el mapa deja la llegada terminada. En el final del viaje,
      // el que salta el dibujo no hace nada más, y el siguiente sale del final.
      const { ending } = tripStore.getState();
      tripStore.getState().arrive();
      if (isEndingPlaying(ending)) return;
      if (index !== null) tripStore.getState().goToStop(index);
      else if (ending === 'done') tripStore.getState().showOverview();
    });
    map.on('mousemove', (event) => {
      // En móvil no hay ratón: el que emula un toque dejaría el nombre puesto.
      if (isMobileWidth(container.clientWidth)) return;
      const index = stopAt(event.point);
      const stop = index === null ? undefined : trip.stops[index];
      if (index === null || stop === undefined) {
        leaveStop();
        return;
      }
      map.getCanvas().style.cursor = 'pointer';
      const { x, y } = map.project(stop.coords);
      setHover({ index, x, y });
    });
    map.on('mouseout', leaveStop);
    // Si el mapa se mueve, el punto se va de debajo del ratón.
    map.on('movestart', () => setHover(null));

    // Un 0 es que la tesela (o el style) no ha llegado a su servidor; un 404 trae
    // su código. Con un oyente, MapLibre deja de escribir el error: se escribe aquí.
    map.on('error', ({ error }) => {
      console.error(error);
      const { status, url } = error as Partial<AJAXError>;
      if (status === 0 && url !== undefined) tripStore.getState().reportLoadFailure();
    });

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
  }, [tripStore, trip, legs, stops, chapterColors, bounds]);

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

  // Solo para que el efecto vuelva a correr al cruzar los 768 px: cambian los
  // números de la vista general.
  const isMobile = size !== null && isMobileWidth(size.width);

  useEffect(() => {
    const map = mapRef.current;
    // La ref y no `isStyleReady`: si en el mismo render cambia el basemap, el
    // efecto de arriba ya ha pedido el style nuevo y el estado aún no lo sabe.
    if (map === null || !isStyleLoaded.current) return;
    syncTripLayers(map, tripStore, { legs, stops, chapterColors });
  }, [isStyleReady, isMobile, currentStopIndex, isIntro, isOverview, isEnding, isTravelling, tripStore, legs, stops, chapterColors]);

  // Al final del viaje el trazado entero se dibuja mientras la cámara se aleja:
  // los tramos hechos salen con filtros y solo el que va a medias cambia de datos.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || !isStyleReady || (ending !== 'zooming' && ending !== 'drawing') || legs.features.length === 0) return;
    const source = map.getSource<GeoJSONSource>(SOURCE_ARRIVING);
    if (source === undefined) return;

    const paint = (progress: number) => {
      const drawn = drawnRoute(lengths, progress);
      for (const [layer, filter] of Object.entries(drawnFilters(drawn.legs))) map.setFilter(layer, filter);
      const leg = legs.features[drawn.legs];
      source.setData(
        leg === undefined || drawn.fraction === 0
          ? EMPTY_LINE
          : { type: 'Feature', properties: leg.properties, geometry: { type: 'LineString', coordinates: cutLine(leg.geometry.coordinates, drawn.fraction) } },
      );
    };

    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const t = (now - start) / END_DRAW_MS;
      paint(easeInOutCubic(t));
      if (t < 1) frame = requestAnimationFrame(draw);
    };
    paint(0);
    if (ending === 'drawing') frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      // Se corte donde se corte, el mapa vuelve a lo que diga el store.
      if (mapRef.current !== map || !isStyleLoaded.current) return;
      source.setData(EMPTY_LINE);
      map.setFilter(LAYER.dots, null);
      syncTripLayers(map, tripStore, { legs, stops, chapterColors });
    };
  }, [isStyleReady, ending, lengths, legs, stops, chapterColors, tripStore]);

  // El tramo que llega a la parada se dibuja mientras se vuela hacia ella.
  useEffect(() => {
    const map = mapRef.current;
    const leg = legs.features[currentStopIndex - 1];
    if (map === null || !isStyleReady || !isTravelling || stopStep !== 1 || leg === undefined) return;
    const source = map.getSource<GeoJSONSource>(SOURCE_ARRIVING);
    if (source === undefined) return;

    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const t = (now - start) / ARRIVAL_FLIGHT_MS;
      const coordinates = cutLine(leg.geometry.coordinates, easeInOutCubic(t));
      source.setData({ type: 'Feature', properties: leg.properties, geometry: { type: 'LineString', coordinates } });
      if (t < 1) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      // Al desmontar, el mapa ya se ha ido.
      if (mapRef.current === map) map.getSource<GeoJSONSource>(SOURCE_ARRIVING)?.setData(EMPTY_LINE);
    };
  }, [isStyleReady, isTravelling, currentStopIndex, stopStep, legs]);

  // La cámara sigue al store: la parada activa, la vista general y lo que tapan
  // las placas en cada momento.
  useEffect(() => {
    const map = mapRef.current;
    const stop = trip.stops[currentStopIndex];
    if (map === null || !isStyleReady || size === null || stop === undefined) return;

    const endSheet = isEnding ? endSheetHeight(size.height, { hasPhoto: lastPhoto(trip) !== null, exits: endExits }) : undefined;
    const layout = { isOverview, isPanelOpen, isPanelFolded, tripSheet, hasDayChips, hasActionRow, endSheet, finishButton: currentStopIndex === trip.stops.length - 1 };
    // La cámara deja sitio desde el principio a la tarjeta que crecerá al llegar, sin
    // reencuadrar a medio vuelo; el zoom no cambia con la foto.
    const padding = cameraPadding(size, { ...layout, cardPhotoHeight: cardPhotoHeight(stop.photos[0], size.height) });
    const forZoom = cameraPadding(size, layout);
    zoomPadding.current = forZoom;
    const next = { stopIndex: currentStopIndex, isOverview, padding, request: framingRequest };
    // En móvil, si ya había encuadre, la cámara acompaña a la hoja en vez de
    // saltar. Con movimiento reducido MapLibre lo deja en un salto.
    const settleMs = framing.current !== null && isMobileWidth(size.width) ? SHEET_SETTLE_MS : 0;
    const previous = framing.current;
    const previousSize = framedSize.current ?? size;
    const isResized = previousSize.width !== size.width || previousSize.height !== size.height;
    const move = cameraMove({
      previous,
      next,
      stopCoords: stop.coords,
      focusZoom: focusZoom(size.width),
      frameZoom: neighbourZoom(trip.stops, currentStopIndex, size, forZoom, focusZoom(size.width)),
      isMoving: map.isMoving(),
      flight: flight.current,
      zoom: map.getZoom(),
      // La misma marca que saca «Centrar»: un roce que no la saca se reencuadra.
      keepView: tripStore.getState().isMapMoved && (isResized || isPanelFolded !== wasPanelFolded.current),
    });
    framing.current = next;
    wasPanelFolded.current = isPanelFolded;
    framedSize.current = size;

    switch (move.type) {
      case 'none':
        return;
      case 'fit':
        fitTrip(map, bounds, padding, size, move.animate, isEnding ? END_ZOOM_MS : ARRIVAL_FLIGHT_MS);
        break;
      case 'fly': {
        const target = { center: move.center, zoom: move.zoom };
        map.flyTo({ ...target, padding, duration: ARRIVAL_FLIGHT_MS });
        flight.current = target;
        break;
      }
      case 'jump':
        map.easeTo({ center: move.center, zoom: move.zoom, padding, duration: settleMs });
        break;
      case 'repad':
        map.easeTo({ padding, duration: settleMs });
        return;
      case 'keep': {
        const anchor = keptAnchor({ size: previousSize, padding: previous?.padding ?? padding }, { size, padding });
        map.jumpTo({ center: map.unproject(anchor), padding });
        return;
      }
    }
    // La cámara acaba de encuadrar. Va después de moverla: cortar una inercia
    // del usuario avisa como si fuera suya.
    tripStore.getState().setMapMoved(false);
  }, [isStyleReady, size, currentStopIndex, isOverview, isPanelOpen, isPanelFolded, isIntro, tripSheet, hasDayChips, hasActionRow, isEnding, endExits, framingRequest, trip, bounds, tripStore]);

  // Saltarse la llegada deja también la cámara en su sitio. Va después del efecto
  // de la cámara: si en el mismo render ha salido otro vuelo, `arrival` es `travelling`.
  useEffect(() => {
    const map = mapRef.current;
    const target = flight.current;
    const framed = framing.current;
    if (arrival !== 'there' || map === null || target === null || framed === null || !map.isMoving()) return;
    map.jumpTo({ ...target, padding: framed.padding });
  }, [arrival]);

  // Y saltarse el final, el viaje ya encuadrado.
  const previousEnding = useRef(ending);
  useEffect(() => {
    const map = mapRef.current;
    const framed = framing.current;
    const skipped = previousEnding.current === 'zooming' && ending === 'done';
    previousEnding.current = ending;
    if (skipped && map !== null && framed !== null && size !== null) fitTrip(map, bounds, framed.padding, size, false);
  }, [ending, size, bounds]);

  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="h-full w-full" />
      <StopTooltip hover={hover} />
      <MapControls
        // Con el evento, como la rueda: es la persona quien amplía.
        onZoomIn={(originalEvent) => mapRef.current?.zoomIn({}, { originalEvent })}
        onZoomOut={(originalEvent) => mapRef.current?.zoomOut({}, { originalEvent })}
        {...edges}
      />
    </div>
  );
}
