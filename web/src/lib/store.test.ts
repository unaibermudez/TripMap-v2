import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARRIVAL_FLIGHT_MS, ARRIVAL_PHOTO_MS } from '@/lib/arrival';
import { END_DRAW_MS, END_PHOTO_MS, END_ZOOM_MS } from '@/lib/ending';
import {
  createTripStore,
  selectCurrentChapter,
  selectCurrentPhoto,
  selectCurrentStop,
  type TripStore,
} from '@/lib/store';
import { testStop, testTrip } from '@/lib/testing';

function photos(count: number): { src: string; width: number; height: number }[] {
  return Array.from({ length: count }, (_, i) => ({ src: `/f${i}.jpg`, width: 4, height: 3 }));
}

/**
 * Cuatro paradas en dos capítulos: "norte" es a y b, "sur" es c y d. La a tiene
 * tres fotos, la c dos, y la b y la d ninguna.
 */
function makeStore({ intro = false }: { intro?: boolean } = {}): TripStore {
  return createTripStore(
    testTrip([
      [
        'norte',
        [testStop('a', [0, 0], { photos: photos(3) }), testStop('b', [1, 0])],
      ],
      [
        'sur',
        [testStop('c', [2, 0], { photos: photos(2) }), testStop('d', [3, 0])],
      ],
    ]),
    { intro },
  );
}
function indexOf(store: TripStore): number {
  return store.getState().currentStopIndex;
}

describe('createTripStore', () => {
  it('empieza en la primera parada, con la hoja recogida', () => {
    const store = makeStore();

    expect(indexOf(store)).toBe(0);
    expect(store.getState().isPanelOpen).toBe(false);
  });

  it('empieza fuera de la vista general, en la primera foto y con la galería cerrada', () => {
    const store = makeStore();

    expect(store.getState().isOverview).toBe(false);
    expect(store.getState().photoIndex).toBe(0);
    expect(store.getState().isGalleryOpen).toBe(false);
  });

  it('expone el viaje tal cual', () => {
    const store = makeStore();
    expect(store.getState().trip.stops).toHaveLength(4);
  });
});

describe('next y prev', () => {
  it('avanzan y retroceden de una en una', () => {
    const store = makeStore();
    const { next, prev } = store.getState();

    next();
    expect(indexOf(store)).toBe(1);
    next();
    expect(indexOf(store)).toBe(2);
    prev();
    expect(indexOf(store)).toBe(1);
  });

  it('no pasan de la última parada', () => {
    const store = makeStore();
    const { goToStop, next } = store.getState();

    goToStop(3);
    next();
    expect(indexOf(store)).toBe(3);
  });

  it('no pasan de la primera parada', () => {
    const store = makeStore();

    store.getState().prev();
    expect(indexOf(store)).toBe(0);
  });
});

describe('goToStop', () => {
  it('recorta los índices fuera de rango', () => {
    const store = makeStore();
    const { goToStop } = store.getState();

    goToStop(99);
    expect(indexOf(store)).toBe(3);
    goToStop(-4);
    expect(indexOf(store)).toBe(0);
  });

  it('trunca los índices fraccionarios', () => {
    const store = makeStore();

    store.getState().goToStop(2.8);
    expect(indexOf(store)).toBe(2);
  });

  it('ignora los índices que no son números', () => {
    const store = makeStore();
    const { goToStop } = store.getState();

    goToStop(2);
    goToStop(Number.NaN);
    goToStop(Number.POSITIVE_INFINITY);
    expect(indexOf(store)).toBe(2);
  });

  it('no avisa a los suscriptores si el índice no cambia', () => {
    const store = makeStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.getState().goToStop(0);
    expect(listener).not.toHaveBeenCalled();

    store.getState().goToStop(1);
    expect(listener).toHaveBeenCalledTimes(1);

    // Recortar hasta un índice ya activo tampoco es un cambio.
    store.getState().goToStop(-1);
    store.getState().goToStop(0);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('goToStop y el estado de la parada', () => {
  it('un cambio de parada vuelve a la primera foto, cierra la galería y sale de la vista general', () => {
    const store = makeStore();
    const { setPhoto, openGallery, showOverview, goToStop } = store.getState();

    setPhoto(2);
    openGallery();
    showOverview();
    goToStop(2);

    expect(indexOf(store)).toBe(2);
    expect(store.getState().photoIndex).toBe(0);
    expect(store.getState().isGalleryOpen).toBe(false);
    expect(store.getState().isOverview).toBe(false);
  });

  it('lo hace con un único aviso', () => {
    const store = makeStore();
    store.getState().setPhoto(1);
    store.getState().openGallery();
    store.getState().showOverview();
    const listener = vi.fn();
    store.subscribe(listener);

    store.getState().goToStop(1);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('next, prev y pickStop también lo hacen', () => {
    const store = makeStore();
    const { setPhoto, openGallery, next, prev, pickStop, goToStop } = store.getState();

    setPhoto(1);
    openGallery();
    next();
    expect(store.getState().photoIndex).toBe(0);
    expect(store.getState().isGalleryOpen).toBe(false);

    goToStop(2);
    setPhoto(1);
    prev();
    expect(store.getState().photoIndex).toBe(0);

    goToStop(0);
    store.getState().showOverview();
    pickStop(2);
    expect(store.getState().isOverview).toBe(false);
  });

  it('elegir la parada activa desde la vista general solo sale de ella', () => {
    const store = makeStore();
    store.getState().setPhoto(2);
    store.getState().showOverview();
    const listener = vi.fn();
    store.subscribe(listener);

    store.getState().goToStop(0);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getState().isOverview).toBe(false);
    expect(indexOf(store)).toBe(0);
    expect(store.getState().photoIndex).toBe(2);
  });

  it('elegir la parada activa fuera de la vista general no avisa ni toca la galería', () => {
    const store = makeStore();
    store.getState().setPhoto(1);
    store.getState().openGallery();
    const listener = vi.fn();
    store.subscribe(listener);

    store.getState().goToStop(0);

    expect(listener).not.toHaveBeenCalled();
    expect(store.getState().photoIndex).toBe(1);
    expect(store.getState().isGalleryOpen).toBe(true);
  });
});

describe('setBasemap', () => {
  it('empieza en el basemap por defecto y cambia al pedirlo', () => {
    const store = makeStore();

    expect(store.getState().basemapId).toBe('satellite');
    store.getState().setBasemap('positron');
    expect(store.getState().basemapId).toBe('positron');
  });

  it('no avisa a los suscriptores si es el basemap que ya está puesto', () => {
    const store = makeStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.getState().setBasemap('satellite');
    expect(listener).not.toHaveBeenCalled();

    store.getState().setBasemap('positron');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('no toca la parada activa', () => {
    const store = makeStore();

    store.getState().goToStop(2);
    store.getState().setBasemap('positron');
    expect(indexOf(store)).toBe(2);
  });
});

describe('togglePanel', () => {
  it('abre y cierra la hoja del panel', () => {
    const store = makeStore();

    store.getState().togglePanel();
    expect(store.getState().isPanelOpen).toBe(true);
    store.getState().togglePanel();
    expect(store.getState().isPanelOpen).toBe(false);
  });

  it('no toca la parada activa', () => {
    const store = makeStore();

    store.getState().goToStop(2);
    store.getState().togglePanel();
    expect(indexOf(store)).toBe(2);
  });
});

describe('showOverview y exitOverview', () => {
  it('entran y salen de la vista general', () => {
    const store = makeStore();

    store.getState().showOverview();
    expect(store.getState().isOverview).toBe(true);
    store.getState().exitOverview();
    expect(store.getState().isOverview).toBe(false);
  });

  it('al entrar se recoge la hoja del panel', () => {
    const store = makeStore();

    store.getState().togglePanel();
    store.getState().showOverview();
    expect(store.getState().isPanelOpen).toBe(false);
  });

  it('no avisan dos veces del mismo estado', () => {
    const store = makeStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.getState().exitOverview();
    expect(listener).not.toHaveBeenCalled();

    store.getState().showOverview();
    store.getState().exitOverview();
    store.getState().exitOverview();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('pedirla estando ya en ella la vuelve a encuadrar y quita «Centrar»', () => {
    const store = makeStore();
    store.getState().showOverview();
    store.getState().setMapMoved(true);
    const before = store.getState().framingRequest;

    store.getState().showOverview();

    expect(store.getState().isOverview).toBe(true);
    expect(store.getState().isMapMoved).toBe(false);
    expect(store.getState().framingRequest).toBe(before + 1);
  });

  it('mover el mapa solo avisa cuando cambia', () => {
    const store = makeStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.getState().setMapMoved(false);
    store.getState().setMapMoved(true);
    store.getState().setMapMoved(true);

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('volver a pedirla con la hoja abierta sí la recoge', () => {
    const store = makeStore();

    store.getState().showOverview();
    store.getState().togglePanel();
    store.getState().showOverview();
    expect(store.getState().isPanelOpen).toBe(false);
    expect(store.getState().isOverview).toBe(true);
  });

  it('no tocan la parada activa ni la foto', () => {
    const store = makeStore();

    store.getState().setPhoto(2);
    store.getState().showOverview();
    store.getState().exitOverview();
    expect(indexOf(store)).toBe(0);
    expect(store.getState().photoIndex).toBe(2);
  });
});

describe('openStory', () => {
  it('sale de la vista general y despliega la hoja de una vez', () => {
    const store = makeStore();
    store.getState().showOverview();
    const listener = vi.fn();
    store.subscribe(listener);

    store.getState().openStory();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getState().isOverview).toBe(false);
    expect(store.getState().isPanelOpen).toBe(true);
  });

  it('no toca la parada activa ni la foto', () => {
    const store = makeStore();
    store.getState().setPhoto(1);
    store.getState().showOverview();

    store.getState().openStory();

    expect(indexOf(store)).toBe(0);
    expect(store.getState().photoIndex).toBe(1);
  });

  it('con el relato ya a la vista no avisa', () => {
    const store = makeStore();
    store.getState().togglePanel();
    const listener = vi.fn();
    store.subscribe(listener);

    store.getState().openStory();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('setPhoto', () => {
  it('cambia la foto visible', () => {
    const store = makeStore();

    store.getState().setPhoto(2);
    expect(store.getState().photoIndex).toBe(2);
  });

  it('recorta a las fotos de la parada activa y trunca los fraccionarios', () => {
    const store = makeStore();
    const { setPhoto } = store.getState();

    setPhoto(99);
    expect(store.getState().photoIndex).toBe(2);
    setPhoto(-3);
    expect(store.getState().photoIndex).toBe(0);
    setPhoto(1.7);
    expect(store.getState().photoIndex).toBe(1);
  });

  it('ignora los índices que no son números', () => {
    const store = makeStore();
    const { setPhoto } = store.getState();

    setPhoto(1);
    setPhoto(Number.NaN);
    setPhoto(Number.NEGATIVE_INFINITY);
    expect(store.getState().photoIndex).toBe(1);
  });

  it('no hace nada en una parada sin fotos', () => {
    const store = makeStore();
    store.getState().goToStop(1);
    const listener = vi.fn();
    store.subscribe(listener);

    store.getState().setPhoto(1);
    expect(store.getState().photoIndex).toBe(0);
    expect(listener).not.toHaveBeenCalled();
  });

  it('no avisa si la foto no cambia', () => {
    const store = makeStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.getState().setPhoto(0);
    store.getState().setPhoto(-1);
    expect(listener).not.toHaveBeenCalled();

    store.getState().setPhoto(1);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('nextPhoto y prevPhoto', () => {
  it('avanzan y retroceden de una en una', () => {
    const store = makeStore();
    const { nextPhoto, prevPhoto } = store.getState();

    nextPhoto();
    expect(store.getState().photoIndex).toBe(1);
    nextPhoto();
    expect(store.getState().photoIndex).toBe(2);
    prevPhoto();
    expect(store.getState().photoIndex).toBe(1);
  });

  it('se quedan en los extremos sin dar la vuelta ni avisar', () => {
    const store = makeStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.getState().prevPhoto();
    expect(store.getState().photoIndex).toBe(0);
    expect(listener).not.toHaveBeenCalled();

    store.getState().setPhoto(2);
    store.getState().nextPhoto();
    expect(store.getState().photoIndex).toBe(2);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('miran las fotos de la parada activa', () => {
    const store = makeStore();

    store.getState().goToStop(2);
    store.getState().nextPhoto();
    store.getState().nextPhoto();
    expect(store.getState().photoIndex).toBe(1);
  });
});

describe('openGallery y closeGallery', () => {
  it('abren la galería en la foto visible', () => {
    const store = makeStore();

    store.getState().setPhoto(1);
    store.getState().openGallery();
    expect(store.getState().isGalleryOpen).toBe(true);
    expect(store.getState().photoIndex).toBe(1);

    store.getState().closeGallery();
    expect(store.getState().isGalleryOpen).toBe(false);
    expect(store.getState().photoIndex).toBe(1);
  });

  it('abren en la foto pedida, recortada', () => {
    const store = makeStore();

    store.getState().openGallery(2);
    expect(store.getState().photoIndex).toBe(2);

    store.getState().closeGallery();
    store.getState().openGallery(99);
    expect(store.getState().photoIndex).toBe(2);
  });

  it('con la galería ya abierta, pedir otra foto la cambia', () => {
    const store = makeStore();

    store.getState().openGallery(0);
    store.getState().openGallery(1);
    expect(store.getState().isGalleryOpen).toBe(true);
    expect(store.getState().photoIndex).toBe(1);
  });

  it('una foto que no es un número abre en la visible', () => {
    const store = makeStore();

    store.getState().setPhoto(2);
    store.getState().openGallery(Number.NaN);
    expect(store.getState().isGalleryOpen).toBe(true);
    expect(store.getState().photoIndex).toBe(2);
  });

  it('no se abre en una parada sin fotos', () => {
    const store = makeStore();
    store.getState().goToStop(1);
    const listener = vi.fn();
    store.subscribe(listener);

    store.getState().openGallery();
    store.getState().openGallery(0);
    expect(store.getState().isGalleryOpen).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });

  it('no avisan dos veces del mismo estado', () => {
    const store = makeStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.getState().closeGallery();
    expect(listener).not.toHaveBeenCalled();

    store.getState().openGallery();
    store.getState().openGallery();
    store.getState().openGallery(0);
    store.getState().closeGallery();
    store.getState().closeGallery();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('no tocan la parada activa', () => {
    const store = makeStore();

    store.getState().goToStop(2);
    store.getState().openGallery(1);
    store.getState().closeGallery();
    expect(indexOf(store)).toBe(2);
  });
});

describe('selectores derivados', () => {
  it('la parada activa es la del índice', () => {
    const store = makeStore();

    expect(selectCurrentStop(store.getState()).id).toBe('a');
    store.getState().next();
    expect(selectCurrentStop(store.getState()).id).toBe('b');
  });

  it('el capítulo activo se deriva de la parada activa', () => {
    const store = makeStore();

    expect(selectCurrentChapter(store.getState()).id).toBe('norte');
    store.getState().goToStop(2);
    expect(selectCurrentChapter(store.getState()).id).toBe('sur');
  });

  it('devuelven siempre la misma referencia mientras no cambie el índice', () => {
    const store = makeStore();

    expect(selectCurrentStop(store.getState())).toBe(selectCurrentStop(store.getState()));
    expect(selectCurrentChapter(store.getState())).toBe(selectCurrentChapter(store.getState()));
  });
});

describe('selectCurrentPhoto', () => {
  it('es la foto visible de la parada activa', () => {
    const store = makeStore();
    expect(selectCurrentPhoto(store.getState())?.src).toBe('/f0.jpg');

    store.getState().setPhoto(2);
    expect(selectCurrentPhoto(store.getState())?.src).toBe('/f2.jpg');
  });

  it('vuelve a la primera al cambiar de parada', () => {
    const store = makeStore();
    store.getState().setPhoto(2);
    store.getState().goToStop(2);
    expect(selectCurrentPhoto(store.getState())?.src).toBe('/f0.jpg');
  });

  it('es null en una parada sin fotos', () => {
    const store = makeStore();
    store.getState().goToStop(1);
    expect(selectCurrentPhoto(store.getState())).toBeNull();
  });
});

describe('portada', () => {
  it('sin ella, la app empieza en la primera parada como siempre', () => {
    const state = makeStore().getState();
    expect(state.isIntro).toBe(false);
    expect(state.hasIntro).toBe(false);
    expect(state.isOverview).toBe(false);
  });

  it('con ella, empieza en la vista general de la parada 0', () => {
    const state = makeStore({ intro: true }).getState();
    expect(state.isIntro).toBe(true);
    expect(state.hasIntro).toBe(true);
    expect(state.isOverview).toBe(true);
    expect(state.currentStopIndex).toBe(0);
  });

  it('empezar el viaje lleva a la parada 0 sin saltársela', () => {
    const store = makeStore({ intro: true });
    store.getState().startTrip();
    expect(store.getState().isIntro).toBe(false);
    expect(store.getState().isOverview).toBe(false);
    expect(indexOf(store)).toBe(0);
  });

  it('desde la portada, siguiente empieza el viaje y anterior no hace nada', () => {
    const store = makeStore({ intro: true });
    store.getState().prev();
    expect(store.getState().isIntro).toBe(true);
    store.getState().next();
    expect(store.getState().isIntro).toBe(false);
    expect(indexOf(store)).toBe(0);
  });

  it('ir a cualquier parada sale de la portada', () => {
    const store = makeStore({ intro: true });
    store.getState().goToStop(2);
    expect(store.getState().isIntro).toBe(false);
    expect(indexOf(store)).toBe(2);
  });

  it('volver a la portada deja la parada 0 y cierra hoja y galería', () => {
    const store = makeStore({ intro: true });
    store.getState().goToStop(2);
    store.getState().openGallery(1);
    store.getState().showIntro();
    const state = store.getState();
    expect(state.isIntro).toBe(true);
    expect(state.isOverview).toBe(true);
    expect(state.currentStopIndex).toBe(0);
    expect(state.isGalleryOpen).toBe(false);
    expect(state.isPanelOpen).toBe(false);
  });
});

describe('setSheetFull', () => {
  it('pasa de media a completa solo con la hoja desplegada', () => {
    const store = makeStore();
    store.getState().setSheetFull(true);
    expect(store.getState().isSheetFull).toBe(false);
    store.getState().togglePanel();
    store.getState().setSheetFull(true);
    expect(store.getState().isSheetFull).toBe(true);
  });

  it('cambiar de parada no la encoge; recogerla, la vista general y la portada sí', () => {
    const store = makeStore({ intro: true });
    for (const close of ['togglePanel', 'showOverview', 'showIntro'] as const) {
      store.getState().goToStop(1);
      store.getState().openStory();
      store.getState().setSheetFull(true);
      store.getState().goToStop(2);
      expect(store.getState().isSheetFull).toBe(true);
      store.getState()[close]();
      expect(store.getState().isSheetFull).toBe(false);
    }
  });
});

describe('showNextStopPhotos', () => {
  it('salta a la primera foto de la siguiente parada que tenga, sin cerrar la galería', () => {
    const store = makeStore();
    store.getState().openGallery(2);

    store.getState().showNextStopPhotos();

    expect(store.getState()).toMatchObject({ currentStopIndex: 2, photoIndex: 0, isGalleryOpen: true });
  });

  it('no hace nada en la última parada con fotos ni con la galería cerrada', () => {
    const store = makeStore();
    store.getState().showNextStopPhotos();
    expect(indexOf(store)).toBe(0);

    store.getState().goToStop(2);
    store.getState().openGallery();
    store.getState().showNextStopPhotos();
    expect(indexOf(store)).toBe(2);
  });
});

describe('la llegada a la parada', () => {
  const flight = ARRIVAL_FLIGHT_MS;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const travelling = (animates = true) =>
    createTripStore(
      testTrip([['norte', [testStop('a', [0, 0]), testStop('b', [1, 0], { photos: photos(2) }), testStop('c', [2, 0]), testStop('d', [3, 0])]]]),
      { animates: () => animates },
    );

  it('va de camino lo que dura el vuelo, entra la foto y se queda', () => {
    const store = travelling();
    store.getState().next();
    expect(store.getState().arrival).toBe('travelling');
    vi.advanceTimersByTime(flight - 1);
    expect(store.getState().arrival).toBe('travelling');
    vi.advanceTimersByTime(1);
    expect(store.getState().arrival).toBe('arriving');
    vi.advanceTimersByTime(ARRIVAL_PHOTO_MS);
    expect(store.getState().arrival).toBe('there');
  });

  it('se salta, y lo que quedaba pendiente no vuelve a moverla', () => {
    const store = travelling();
    store.getState().next();
    store.getState().arrive();
    expect(store.getState().arrival).toBe('there');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('avanzar deprisa cancela la llegada anterior: solo queda la de la última', () => {
    const store = travelling();
    for (let i = 0; i < 3; i++) {
      store.getState().next();
      vi.advanceTimersByTime(flight - 100);
      expect(store.getState().arrival).toBe('travelling');
      expect(vi.getTimerCount()).toBe(1);
    }
    expect(store.getState().currentStopIndex).toBe(3);
    vi.advanceTimersByTime(100);
    expect(store.getState().arrival).toBe('arriving');
  });

  it('con movimiento reducido no hay camino', () => {
    const store = travelling(false);
    store.getState().next();
    expect(store.getState().arrival).toBe('there');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('abrir el relato o las fotos, o ver el viaje entero, la deja terminada', () => {
    for (const action of ['openStory', 'showOverview', 'showIntro'] as const) {
      const store = travelling();
      store.getState().next();
      store.getState()[action]();
      expect(store.getState().arrival, action).toBe('there');
    }
    const store = travelling();
    store.getState().next();
    store.getState().openGallery(0);
    expect(store.getState().arrival).toBe('there');
  });
});

describe('el final del viaje', () => {
  const animated = (): TripStore => {
    const store = createTripStore(
      testTrip([['norte', [testStop('a', [0, 0]), testStop('b', [1, 0])]]]),
      { intro: true, animates: () => true },
    );
    store.getState().pickStop(1);
    store.getState().arrive();
    return store;
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('desde la última parada se aleja, dibuja, enseña la foto y termina en 4,7 s', () => {
    const store = animated();
    store.getState().showEnding();
    expect(store.getState()).toMatchObject({ ending: 'zooming', isOverview: true, currentStopIndex: 1 });
    vi.advanceTimersByTime(END_ZOOM_MS);
    expect(store.getState().ending).toBe('drawing');
    vi.advanceTimersByTime(END_DRAW_MS);
    expect(store.getState().ending).toBe('revealing');
    vi.advanceTimersByTime(END_PHOTO_MS);
    expect(store.getState().ending).toBe('done');
    expect(END_ZOOM_MS + END_DRAW_MS + END_PHOTO_MS).toBe(4700);
  });

  it('solo se entra desde la última parada', () => {
    const store = makeStore();
    store.getState().showEnding();
    expect(store.getState().ending).toBeNull();
  });

  it('se salta, y ya no queda ningún paso pendiente', () => {
    const store = animated();
    store.getState().showEnding();
    store.getState().arrive();
    vi.advanceTimersByTime(10_000);
    expect(store.getState().ending).toBe('done');
  });

  it('sin movimiento, o con una sola parada, sale ya terminado', () => {
    const still = makeStore();
    still.getState().goToStop(3);
    still.getState().showEnding();
    expect(still.getState().ending).toBe('done');

    const single = createTripStore(testTrip([['norte', [testStop('a', [0, 0])]]]), { animates: () => true });
    single.getState().showEnding();
    expect(single.getState().ending).toBe('done');
  });

  it.each([
    ['anterior', (s: TripStore) => s.getState().prev(), { isOverview: false, currentStopIndex: 1 }],
    ['Esc', (s: TripStore) => s.getState().exitOverview(), { isOverview: false, currentStopIndex: 1 }],
    ['elegir otra parada', (s: TripStore) => s.getState().goToStop(0), { isOverview: false, currentStopIndex: 0 }],
    ['elegir la última', (s: TripStore) => s.getState().goToStop(1), { isOverview: false, currentStopIndex: 1 }],
    ['una parada de una lista', (s: TripStore) => s.getState().pickStop(0), { isOverview: false, currentStopIndex: 0 }],
    ['elegir la última en una lista', (s: TripStore) => s.getState().pickStop(1), { isOverview: false, currentStopIndex: 1 }],
    ['la vista general', (s: TripStore) => s.getState().showOverview(), { isOverview: true, currentStopIndex: 1 }],
    ['la portada', (s: TripStore) => s.getState().showIntro(), { isIntro: true, currentStopIndex: 0 }],
  ])('%s sale del final a medio dibujar y no vuelve a él', (_name, leave, expected) => {
    const store = animated();
    store.getState().showEnding();
    vi.advanceTimersByTime(END_ZOOM_MS + 500);
    leave(store);
    vi.advanceTimersByTime(10_000);
    expect(store.getState()).toMatchObject({ ...expected, ending: null });
  });

  it('«siguiente» no hace nada en el final', () => {
    const store = animated();
    store.getState().showEnding();
    store.getState().next();
    expect(store.getState().ending).toBe('zooming');
  });

  it('«siguiente» en la última parada lleva al final', () => {
    const store = animated();
    store.getState().next();
    expect(store.getState()).toMatchObject({ ending: 'zooming', currentStopIndex: 1 });
  });

  it('desde la vista general de la última, «siguiente» vuelve antes a la parada', () => {
    const store = animated();
    store.getState().showOverview();
    store.getState().next();
    expect(store.getState()).toMatchObject({ ending: null, isOverview: false, currentStopIndex: 1 });
  });

  it('cambiar de mapa a medio dibujo lo deja terminado', () => {
    const store = animated();
    store.getState().showEnding();
    vi.advanceTimersByTime(END_ZOOM_MS + 500);
    store.getState().setBasemap('positron');
    expect(store.getState().ending).toBe('done');
    vi.advanceTimersByTime(10_000);
    expect(store.getState().ending).toBe('done');
  });
});
