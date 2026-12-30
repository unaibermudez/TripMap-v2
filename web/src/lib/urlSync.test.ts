// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTripStore, type TripStore } from '@/lib/store';
import { testStop, testTrip } from '@/lib/testing';
import { readStopId, syncStoreWithUrl, withStopId } from '@/lib/urlSync';

/**
 * Cuatro paradas en dos capítulos, con ids cortos para leerlos en la URL. La b
 * tiene dos fotos para poder mover la foto y la galería.
 */
function makeStore(intro = false): TripStore {
  const photos = [
    { src: '/b0.jpg', width: 4, height: 3 },
    { src: '/b1.jpg', width: 4, height: 3 },
  ];
  return createTripStore(
    testTrip([
      ['norte', [testStop('a', [0, 0]), testStop('b', [1, 0], { photos })]],
      ['sur', [testStop('c', [2, 0]), testStop('d', [3, 0])]],
    ]),
    { intro },
  );
}
let disconnect: (() => void) | undefined;

/** Arranca la sincronización sobre la URL actual y devuelve el store conectado. */
function connect(url = '/', intro = false): TripStore {
  window.history.replaceState(null, '', url);
  const store = makeStore(intro);
  disconnect = syncStoreWithUrl(store);
  return store;
}

function currentUrl(): string {
  return `${window.location.pathname}${window.location.search}`;
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  disconnect?.();
  disconnect = undefined;
});

describe('readStopId', () => {
  it('lee el parámetro y devuelve null si no está o está vacío', () => {
    expect(readStopId('?stop=fez')).toBe('fez');
    expect(readStopId('?otro=1&stop=fez')).toBe('fez');
    expect(readStopId('')).toBeNull();
    expect(readStopId('?otro=1')).toBeNull();
    expect(readStopId('?stop=')).toBeNull();
  });
});

describe('withStopId', () => {
  it('pone, cambia y quita el parámetro conservando los demás', () => {
    expect(withStopId('', 'fez')).toBe('?stop=fez');
    expect(withStopId('?stop=tanger', 'fez')).toBe('?stop=fez');
    expect(withStopId('?otro=1&stop=tanger', 'fez')).toBe('?otro=1&stop=fez');
    expect(withStopId('?otro=1&stop=tanger', null)).toBe('?otro=1');
    expect(withStopId('?stop=tanger', null)).toBe('');
  });
});

describe('al conectar', () => {
  it('adopta la parada del parámetro sin tocar el historial', () => {
    const length = window.history.length;
    const store = connect('/?stop=c');

    expect(store.getState().currentStopIndex).toBe(2);
    expect(currentUrl()).toBe('/?stop=c');
    expect(window.history.length).toBe(length);
  });

  it('sin parámetro se queda en la primera parada y deja la URL como está', () => {
    const store = connect('/');

    expect(store.getState().currentStopIndex).toBe(0);
    expect(currentUrl()).toBe('/');
  });

  it('un id que no existe cae a la primera parada y se limpia (§3.2)', () => {
    const length = window.history.length;
    const store = connect('/?stop=zzz');

    expect(store.getState().currentStopIndex).toBe(0);
    expect(currentUrl()).toBe('/');
    expect(window.history.length).toBe(length);
  });

  it('al limpiar el id malo conserva el resto de la query', () => {
    connect('/?otro=1&stop=zzz');
    expect(currentUrl()).toBe('/?otro=1');
  });
});

describe('navegación discreta', () => {
  it('escribe el id de la parada y empuja una entrada de historial', () => {
    const store = connect('/');
    const length = window.history.length;

    store.getState().next();
    expect(currentUrl()).toBe('/?stop=b');
    expect(window.history.length).toBe(length + 1);

    store.getState().goToStop(2);
    expect(currentUrl()).toBe('/?stop=c');
    expect(window.history.length).toBe(length + 2);
  });

  it('no empuja nada si el índice no cambia', () => {
    const store = connect('/?stop=d');
    const length = window.history.length;

    store.getState().goToStop(4);
    store.getState().goToStop(3);
    expect(currentUrl()).toBe('/?stop=d');
    expect(window.history.length).toBe(length);
  });

  it('conserva el resto de la query', () => {
    const store = connect('/?otro=1');

    store.getState().next();
    expect(currentUrl()).toBe('/?otro=1&stop=b');
  });
});

describe('estado que no es la parada', () => {
  it('la vista general no toca el historial', () => {
    const store = connect('/?stop=b');
    const length = window.history.length;

    store.getState().showOverview();
    store.getState().exitOverview();
    store.getState().showOverview();
    store.getState().openStory();

    expect(currentUrl()).toBe('/?stop=b');
    expect(window.history.length).toBe(length);
  });

  it('cambiar de foto no toca el historial', () => {
    const store = connect('/?stop=b');
    const length = window.history.length;

    store.getState().setPhoto(1);
    store.getState().prevPhoto();
    store.getState().nextPhoto();
    expect(store.getState().photoIndex).toBe(1);

    expect(currentUrl()).toBe('/?stop=b');
    expect(window.history.length).toBe(length);
  });

  it('salir de la vista general eligiendo la parada activa no toca el historial', () => {
    const store = connect('/?stop=b');
    const length = window.history.length;

    store.getState().showOverview();
    store.getState().goToStop(1);

    expect(store.getState().isOverview).toBe(false);
    expect(currentUrl()).toBe('/?stop=b');
    expect(window.history.length).toBe(length);
  });
});

describe('botón de atrás', () => {
  it('aplica la URL al store sin volver a escribir en el historial', () => {
    const store = connect('/');
    store.getState().goToStop(2);
    const length = window.history.length;

    window.history.replaceState(null, '', '/?stop=b');
    window.dispatchEvent(new PopStateEvent('popstate'));

    expect(store.getState().currentStopIndex).toBe(1);
    expect(currentUrl()).toBe('/?stop=b');
    expect(window.history.length).toBe(length);
  });

  it('volver a una URL sin parámetro lleva a la primera parada', () => {
    const store = connect('/');
    store.getState().goToStop(2);

    window.history.replaceState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));

    expect(store.getState().currentStopIndex).toBe(0);
  });

  it('un id que no existe lleva a la primera parada', () => {
    const store = connect('/');
    store.getState().goToStop(2);

    window.history.replaceState(null, '', '/?stop=zzz');
    window.dispatchEvent(new PopStateEvent('popstate'));

    expect(store.getState().currentStopIndex).toBe(0);
  });

  it('recorre hacia atrás las paradas visitadas', async () => {
    const store = connect('/');
    const { next } = store.getState();

    next();
    next();
    expect(currentUrl()).toBe('/?stop=c');

    window.history.back();
    await expect.poll(() => store.getState().currentStopIndex).toBe(1);
    expect(currentUrl()).toBe('/?stop=b');

    window.history.back();
    await expect.poll(() => store.getState().currentStopIndex).toBe(0);
    expect(currentUrl()).toBe('/');
  });
});

describe('al desconectar', () => {
  it('deja de escribir en la URL y de escuchar el historial', () => {
    const store = connect('/');
    disconnect?.();
    disconnect = undefined;

    store.getState().goToStop(2);
    expect(currentUrl()).toBe('/');

    window.history.replaceState(null, '', '/?stop=a');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(store.getState().currentStopIndex).toBe(2);
  });
});

describe('syncStoreWithUrl con portada', () => {
  it('sin parámetro se queda en la portada y no toca la URL', () => {
    const store = connect('/', true);
    expect(store.getState().isIntro).toBe(true);
    expect(currentUrl()).toBe('/');
  });

  it('con una parada en la URL entra directo en ella, también si es la primera', () => {
    expect(connect('/?stop=c', true).getState().currentStopIndex).toBe(2);
    disconnect?.();
    const store = connect('/?stop=a', true);
    expect(store.getState().isIntro).toBe(false);
    expect(store.getState().currentStopIndex).toBe(0);
  });

  it('empezar el viaje deja una entrada con la primera parada', () => {
    const store = connect('/', true);
    store.getState().startTrip();
    expect(currentUrl()).toBe('/?stop=a');
  });

  it('volver a la portada quita el parámetro', () => {
    const store = connect('/?stop=c', true);
    store.getState().showIntro();
    expect(currentUrl()).toBe('/');
  });

  it('atrás hasta una entrada sin parámetro vuelve a la portada', () => {
    const store = connect('/', true);
    store.getState().startTrip();
    store.getState().next();

    window.history.replaceState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));

    expect(store.getState().isIntro).toBe(true);
    expect(store.getState().currentStopIndex).toBe(0);
    expect(currentUrl()).toBe('/');
  });
});

describe('la búsqueda en el historial', () => {
  it('abrirla añade una entrada con la misma URL y «atrás» la cierra sin moverse', async () => {
    const store = connect('/?stop=b');
    store.getState().showOverview();
    const length = window.history.length;

    store.getState().openSearch();
    expect(window.history.length).toBe(length + 1);
    expect(currentUrl()).toBe('/?stop=b');

    window.history.back();
    await expect.poll(() => store.getState().isSearchOpen).toBe(false);
    expect(store.getState().isOverview).toBe(true);
  });

  it('cerrarla desde la pantalla deshace la entrada sin salir de la vista general', async () => {
    const store = connect('/?stop=b');
    store.getState().showOverview();
    let pops = 0;
    const count = () => pops++;
    window.addEventListener('popstate', count);

    store.getState().openSearch();
    store.getState().closeSearch();
    await expect.poll(() => pops).toBe(1);
    window.removeEventListener('popstate', count);

    expect(store.getState().isOverview).toBe(true);
    expect(currentUrl()).toBe('/?stop=b');
  });

  it('al recargar con la búsqueda abierta se deshace su entrada', async () => {
    connect('/?stop=b').getState().openSearch();
    disconnect?.();
    let pops = 0;
    const count = () => pops++;
    window.addEventListener('popstate', count);

    const store = makeStore();
    disconnect = syncStoreWithUrl(store);
    await expect.poll(() => pops).toBe(1);
    window.removeEventListener('popstate', count);
    expect(window.history.state?.layers).toBeUndefined();
    expect(currentUrl()).toBe('/?stop=b');
    expect(store.getState().currentStopIndex).toBe(1);
  });

  it('elegir otra parada deja una sola entrada nueva', async () => {
    const store = connect('/?stop=b');
    store.getState().openSearch();
    const length = window.history.length;
    store.getState().pickStop(3);

    expect(window.history.length).toBe(length);
    expect(currentUrl()).toBe('/?stop=d');
    window.history.back();
    await expect.poll(() => currentUrl()).toBe('/?stop=b');
    expect(store.getState().currentStopIndex).toBe(1);
  });
});

describe('lo abierto encima en el historial', () => {
  let mobile = true;

  function connectLayers(url: string): TripStore {
    window.history.replaceState(null, '', url);
    const store = makeStore();
    disconnect = syncStoreWithUrl(store, () => mobile);
    return store;
  }

  const layers = (): unknown => window.history.state?.layers ?? [];

  /** Hace algo que retrocede y espera a que llegue el `popstate`. */
  async function popping(change: () => void): Promise<void> {
    const popped = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
    change();
    await popped;
  }

  const back = () => popping(() => window.history.back());
  const forward = () => popping(() => window.history.forward());

  /** En la parada b (la de las fotos), con una entrada anterior en a. */
  function onB(): TripStore {
    const store = connectLayers('/?stop=a');
    store.getState().next();
    return store;
  }

  beforeEach(() => {
    mobile = true;
  });

  it('el final añade su entrada con la misma URL y «atrás» vuelve a la última parada', async () => {
    const store = connectLayers('/?stop=c');
    store.getState().next();
    store.getState().showEnding();
    expect(layers()).toEqual(['end']);
    expect(currentUrl()).toBe('/?stop=d');

    await back();
    expect(store.getState()).toMatchObject({ ending: null, isOverview: false, currentStopIndex: 3 });
    expect(currentUrl()).toBe('/?stop=d');

    await forward();
    expect(store.getState().ending).toBe('done');
  });

  it('desde el final, ir a otra parada gasta su entrada y «atrás» vuelve a la última', async () => {
    const store = connectLayers('/?stop=c');
    store.getState().next();
    store.getState().showEnding();
    store.getState().goToStop(1);
    expect(currentUrl()).toBe('/?stop=b');

    await back();
    expect(store.getState()).toMatchObject({ ending: null, currentStopIndex: 3 });
  });

  it('la hoja y la galería añaden su entrada y «atrás» cierra de arriba abajo sin moverse', async () => {
    const store = onB();
    store.getState().openStory();
    store.getState().openGallery(1);
    expect(layers()).toEqual(['sheet', 'gallery']);

    await back();
    expect(store.getState().isGalleryOpen).toBe(false);
    expect(store.getState().isPanelOpen).toBe(true);
    await back();
    expect(store.getState().isPanelOpen).toBe(false);
    expect(currentUrl()).toBe('/?stop=b');
    await back();
    expect(store.getState().currentStopIndex).toBe(0);
  });

  it('cerrar desde la pantalla deshace la entrada', async () => {
    const store = onB();
    store.getState().openStory();
    store.getState().openGallery();

    await popping(() => store.getState().closeGallery());
    expect(layers()).toEqual(['sheet']);
    await popping(() => store.getState().togglePanel());
    expect(layers()).toEqual([]);
    expect(currentUrl()).toBe('/?stop=b');
    await back();
    expect(currentUrl()).toBe('/?stop=a');
  });

  it('cambiar de parada con la hoja abierta sustituye, y «atrás» se queda en la nueva', async () => {
    const store = onB();
    store.getState().openStory();
    const length = window.history.length;
    store.getState().next();

    expect(window.history.length).toBe(length);
    expect(currentUrl()).toBe('/?stop=c');
    await back();
    expect(store.getState().isPanelOpen).toBe(false);
    expect(currentUrl()).toBe('/?stop=c');
  });

  it('volver con la hoja hasta la parada anterior no deja un «atrás» sin efecto', async () => {
    window.history.pushState(null, '', '/fuera');
    window.history.pushState(null, '', '/?stop=a');
    const store = makeStore();
    disconnect = syncStoreWithUrl(store, () => true);
    store.getState().next();
    store.getState().openStory();
    store.getState().prev();

    await back();
    await expect.poll(() => window.history.state?.from).toBeUndefined();
    expect(currentUrl()).toBe('/?stop=a');
    await back();
    expect(window.location.pathname).toBe('/fuera');
  });

  it('«adelante» vuelve a abrir lo cerrado', async () => {
    const store = onB();
    store.getState().openStory();
    await back();

    await forward();
    expect(store.getState().isPanelOpen).toBe(true);
    expect(layers()).toEqual(['sheet']);
    expect(currentUrl()).toBe('/?stop=b');
  });

  it('al recargar con la hoja y la galería abiertas se deshacen sus entradas, también si se monta dos veces', async () => {
    const before = onB();
    before.getState().openStory();
    before.getState().next();
    before.getState().prev();
    before.getState().openGallery();
    disconnect?.();

    const store = makeStore();
    await popping(() => {
      syncStoreWithUrl(store, () => true)();
      disconnect = syncStoreWithUrl(store, () => true);
    });
    expect(layers()).toEqual([]);
    expect(currentUrl()).toBe('/?stop=b');
    await back();
    expect(currentUrl()).toBe('/?stop=a');
  });

  it('buscar con la hoja abierta y elegir otra parada deja una sola entrada nueva', async () => {
    const store = onB();
    store.getState().openStory();
    store.getState().openSearch();

    await popping(() => store.getState().pickStop(3));
    expect(currentUrl()).toBe('/?stop=d');
    expect(layers()).toEqual([]);
    await back();
    expect(currentUrl()).toBe('/?stop=b');
  });

  it('en escritorio el panel no cuenta, y la galería sí', async () => {
    mobile = false;
    const store = onB();
    const length = window.history.length;
    store.getState().openStory();
    expect(window.history.length).toBe(length);

    store.getState().openGallery();
    await back();
    expect(store.getState().isGalleryOpen).toBe(false);
    expect(store.getState().currentStopIndex).toBe(1);
  });

  it('al ensanchar la ventana con la hoja abierta se deshace su entrada', async () => {
    const store = onB();
    store.getState().openStory();

    mobile = false;
    await popping(() => window.dispatchEvent(new Event('resize')));
    expect(layers()).toEqual([]);
    expect(currentUrl()).toBe('/?stop=b');
  });
});

describe('la llegada al abrir un enlace', () => {
  it('la parada del enlace sale ya puesta; cambiar después sí es un viaje', () => {
    window.history.replaceState(null, '', '/?stop=c');
    const store = createTripStore(testTrip([['norte', ['a', 'b', 'c', 'd'].map((id, i) => testStop(id, [i, 0]))]]), {
      intro: true,
      animates: () => true,
    });
    disconnect = syncStoreWithUrl(store);
    expect(store.getState()).toMatchObject({ currentStopIndex: 2, arrival: 'there' });
    store.getState().next();
    expect(store.getState().arrival).toBe('travelling');
    store.getState().arrive();
  });
});
