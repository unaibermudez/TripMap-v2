import { AttributionControl, GeoJSONSource, LngLatBounds, MapLibreMap, setWorkerUrl, type MapLayerMouseEvent, type MapLayerTouchEvent, type MapMouseEvent, type MapTouchEvent } from 'maplibre-gl';
// Igual que en MapView: sin la URL del worker empaquetado el mapa sale en blanco.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef } from 'react';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { basemapById, DEFAULT_BASEMAP_ID } from '@/lib/basemap';
import {
  EDITOR_LAYER,
  EDITOR_SOURCE_LEGS,
  EDITOR_SOURCE_STOPS,
  EDITOR_STOP_LAYER_IDS,
  editorBounds,
  editorLayers,
  editorLegs,
  editorStops,
  placementTarget,
  roundCoords,
  stopCoordsOf,
  stopIdOf,
} from '@/lib/editorMap';

import {
  dashedRing,
  proposalBounds,
  proposalIdOf,
  proposalLayers,
  proposalPoints,
  PROPOSAL_IMAGE,
  PROPOSAL_IMAGE_FOCUSED,
  PROPOSAL_LAYER,
  PROPOSAL_SOURCE,
  RING,
  RING_FOCUSED,
} from '@/lib/proposalMap';
import { pendingProposals } from '@/lib/stopProposals';

setWorkerUrl(workerUrl);

const FIT_PADDING = 60;
const FIT_MAX_ZOOM = 10;
const SELECT_ZOOM = 6;

/** El mapa del editor: pinta el borrador y deja colocar la parada seleccionada con un clic. */
export function EditorMap() {
  const store = useEditorStoreApi();
  const containerRef = useRef<HTMLDivElement>(null);
  const needsPlacing = useEditorStore((s) => placementTarget(s.draft, s.selectedStopId, s.placing) !== null);
  const moving = useEditorStore((s) => s.placing);
  const circles = useEditorStore((s) => (s.proposals.open ? pendingProposals(s.proposals.batch).length : 0));

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;

    const basemap = basemapById(DEFAULT_BASEMAP_ID);
    const map = new MapLibreMap({
      container,
      style: basemap.style,
      center: [0, 25],
      zoom: 1.5,
      attributionControl: false,
    });
    map.addControl(new AttributionControl({ compact: false }), 'bottom-left');

    let isReady = false;
    let isOverStop = false;
    let isOverProposal = false;
    /** La propuesta cuyo círculo se está arrastrando. */
    let dragging: string | null = null;

    const applyCursor = () => {
      const { draft, selectedStopId, placing } = store.getState();
      const cursor = dragging !== null ? 'grabbing' : isOverProposal ? 'grab' : isOverStop ? 'pointer' : '';
      map.getCanvas().style.cursor = cursor !== '' ? cursor : placementTarget(draft, selectedStopId, placing) === null ? '' : 'crosshair';
    };

    const proposalData = () => {
      const { proposals } = store.getState();
      return proposalPoints(proposals.batch, proposals.open, proposals.moved, proposals.focusedId);
    };

    const pushData = () => {
      const { draft, selectedStopId } = store.getState();
      const stops = map.getSource(EDITOR_SOURCE_STOPS);
      const legs = map.getSource(EDITOR_SOURCE_LEGS);
      if (stops instanceof GeoJSONSource) stops.setData(editorStops(draft, selectedStopId));
      if (legs instanceof GeoJSONSource) legs.setData(editorLegs(draft));
    };

    const pushProposals = () => {
      const source = map.getSource(PROPOSAL_SOURCE);
      if (source instanceof GeoJSONSource) source.setData(proposalData());
    };

    map.on('style.load', () => {
      const { draft, selectedStopId } = store.getState();
      map.addSource(EDITOR_SOURCE_LEGS, { type: 'geojson', data: editorLegs(draft) });
      map.addSource(EDITOR_SOURCE_STOPS, { type: 'geojson', data: editorStops(draft, selectedStopId) });
      for (const layer of editorLayers(basemap.palette)) map.addLayer(layer);
      // Los círculos de las propuestas van encima de la ruta y las paradas, para poder cogerlos.
      map.addImage(PROPOSAL_IMAGE, dashedRing(RING), { pixelRatio: RING.pixelRatio });
      map.addImage(PROPOSAL_IMAGE_FOCUSED, dashedRing(RING_FOCUSED), { pixelRatio: RING.pixelRatio });
      map.addSource(PROPOSAL_SOURCE, { type: 'geojson', data: proposalData() });
      for (const layer of proposalLayers()) map.addLayer(layer);
      isReady = true;

      const bounds = editorBounds(draft);
      if (bounds !== null) {
        const [west, south, east, north] = bounds;
        map.fitBounds(new LngLatBounds([west, south], [east, north]), {
          padding: FIT_PADDING,
          maxZoom: FIT_MAX_ZOOM,
          animate: false,
        });
      }
      applyCursor();
    });

    map.on('click', (event: MapMouseEvent) => {
      if (!isReady) return;
      const { selectStop, placeSelected, focusProposal } = store.getState();
      const proposalId = proposalIdOf(map.queryRenderedFeatures(event.point, { layers: [PROPOSAL_LAYER] })[0]?.properties);
      if (proposalId !== null) {
        focusProposal(proposalId);
        return;
      }
      const hit = map.queryRenderedFeatures(event.point, { layers: [...EDITOR_STOP_LAYER_IDS] })[0];
      const stopId = stopIdOf(hit?.properties);
      if (stopId !== null) {
        selectStop(stopId);
        return;
      }
      placeSelected(roundCoords(event.lngLat.lng, event.lngLat.lat));
    });
    map.on('mouseenter', EDITOR_LAYER.stops, () => {
      isOverStop = true;
      applyCursor();
    });
    map.on('mouseleave', EDITOR_LAYER.stops, () => {
      isOverStop = false;
      applyCursor();
    });

    // Arrastrar un círculo mueve el punto de su propuesta. `preventDefault` en el
    // inicio del gesto impide que el mapa haga pan mientras se arrastra.
    const startDrag = (event: MapLayerMouseEvent | MapLayerTouchEvent) => {
      if ('points' in event && event.points.length !== 1) return;
      const id = proposalIdOf(event.features?.[0]?.properties);
      if (id === null) return;
      event.preventDefault();
      dragging = id;
      window.addEventListener('mouseup', endDrag);
      window.addEventListener('touchend', endDrag);
      window.addEventListener('touchcancel', endDrag);
      store.getState().focusProposal(id);
      applyCursor();
    };
    const moveDrag = (event: MapMouseEvent | MapTouchEvent) => {
      if (dragging === null) return;
      // Soltado fuera del canvas: MapLibre no ve ese `mouseup`; al volver, sin botón pulsado, se acaba el arrastre.
      if (event.originalEvent instanceof MouseEvent && event.originalEvent.buttons === 0) {
        endDrag();
        return;
      }
      store.getState().moveProposal(dragging, roundCoords(event.lngLat.lng, event.lngLat.lat));
    };
    const endDrag = () => {
      window.removeEventListener('mouseup', endDrag);
      window.removeEventListener('touchend', endDrag);
      window.removeEventListener('touchcancel', endDrag);
      if (dragging === null) return;
      dragging = null;
      applyCursor();
    };
    map.on('mousedown', PROPOSAL_LAYER, startDrag);
    map.on('touchstart', PROPOSAL_LAYER, startDrag);
    map.on('mousemove', moveDrag);
    map.on('touchmove', moveDrag);
    map.on('mouseup', endDrag);
    map.on('touchend', endDrag);
    map.on('touchcancel', endDrag);
    map.on('mouseenter', PROPOSAL_LAYER, () => {
      isOverProposal = true;
      applyCursor();
    });
    map.on('mouseleave', PROPOSAL_LAYER, () => {
      isOverProposal = false;
      applyCursor();
    });

    // El mapa se crea una vez y sigue al store por suscripción, sin re-render de React.
    const unsubscribe = store.subscribe((state, previous) => {
      if (!isReady) return;
      if (state.proposals !== previous.proposals) {
        const before = proposalPoints(previous.proposals.batch, previous.proposals.open, previous.proposals.moved, null);
        const now = proposalData();
        pushProposals();
        const bounds = proposalBounds(now);
        // Al aparecer los círculos (panel abierto o lote listo) se encuadran: pueden estar lejos del viaje.
        if (bounds !== null && before.features.length === 0) {
          const [west, south, east, north] = bounds;
          map.fitBounds(new LngLatBounds([west, south], [east, north]), { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM, animate: false });
        } else if (state.proposals.focusedId !== previous.proposals.focusedId && dragging === null) {
          const focused = now.features.find((feature) => feature.properties.focused)?.geometry.coordinates;
          if (focused !== undefined && focused[0] !== undefined && focused[1] !== undefined && !map.getBounds().contains([focused[0], focused[1]])) {
            map.easeTo({ center: [focused[0], focused[1]], duration: 500 });
          }
        }
      }
      const selectionChanged = state.selectedStopId !== previous.selectedStopId;
      const draftChanged = state.draft !== previous.draft;
      const placingChanged = state.placing !== previous.placing;
      if (placingChanged) applyCursor();
      if (!selectionChanged && !draftChanged) return;
      pushData();
      if (selectionChanged || draftChanged) applyCursor();

      const target = stopCoordsOf(state.draft, state.selectedStopId);
      if (target === null) return;
      const moved = target.join() !== (stopCoordsOf(previous.draft, previous.selectedStopId)?.join() ?? '');
      // Al cambiar de parada se centra siempre; si solo cambian sus coordenadas
      // (una búsqueda, escribirlas), cuando han quedado fuera de la vista o el
      // mapa está tan lejos (un viaje vacío abre en todo el mundo) que no se ve
      // dónde ha caído.
      if (selectionChanged || (moved && (!map.getBounds().contains(target) || map.getZoom() < SELECT_ZOOM))) {
        map.easeTo({ center: target, zoom: Math.max(map.getZoom(), SELECT_ZOOM), duration: 800 });
      }
    });

    // Escape sale del modo «Mover en el mapa».
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') store.getState().cancelPlacing();
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      endDrag();
      unsubscribe();
      map.remove();
    };
  }, [store]);

  return (
    <div className="relative h-full w-full" data-proposal-circles={circles}>
      {/* Envoltorio absoluto: la hoja de MapLibre fuerza `position: relative` en su contenedor y lo dejaría sin altura. */}
      <div className="absolute inset-0">
        <div ref={containerRef} className="h-full w-full" />
      </div>
      {needsPlacing ? (
        <p role="status" className="pointer-events-none absolute left-3 top-3 rounded-sm border border-hairline bg-black/70 px-3 py-2 text-sm text-title">
          {moving ? 'Haz clic en el mapa para mover la parada (Esc cancela)' : 'Haz clic en el mapa para colocar la parada'}
        </p>
      ) : null}
    </div>
  );
}
