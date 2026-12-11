import { describe, expect, it } from 'vitest';
import { loadTrip, TripDataError } from '@/lib/loader';
import type { TripInput } from '@/lib/schema';
import { islandia as fixture } from '@/fixtures/islandia';

/** Tres paradas en dos capítulos: el mínimo para probar todas las reglas. */
function makeTrip(): TripInput {
  return {
    title: 'Prueba',
    startDate: '2023-01-01',
    chapters: [
      {
        id: 'norte',
        title: 'Norte',
        color: '#c2410c',
        stops: [
          {
            id: 'a',
            name: 'A',
            country: 'MA',
            coords: [-5, 35],
            dayStart: 1,
            dayEnd: 10,
            title: 'A',
            body: 'cuerpo de a',
          },
          {
            id: 'b',
            name: 'B',
            country: 'MA',
            coords: [-5, 33],
            dayStart: 11,
            title: 'B',
            body: 'cuerpo de b',
            arrivalMode: 'bus',
          },
        ],
      },
      {
        id: 'sur',
        title: 'Sur',
        color: '#0f766e',
        stops: [
          {
            id: 'c',
            name: 'C',
            country: 'MR',
            coords: [-16, 18],
            dayStart: 32,
            dayEnd: 59,
            title: 'C',
            body: 'cuerpo de c',
            arrivalMode: 'car',
            arrivalVia: [[-10, 25]],
          },
        ],
      },
    ],
  };
}

/** Sustituye una parada (por posición en el documento) por una versión con campos crudos. */
function withPatchedStop(index: number, patch: Record<string, unknown>): unknown {
  const trip = makeTrip();
  let position = 0;
  const chapters = trip.chapters.map((chapter) => ({
    ...chapter,
    stops: chapter.stops.map((stop) => (position++ === index ? { ...stop, ...patch } : stop)),
  }));
  return { ...trip, chapters };
}

describe('loadTrip', () => {
  it('acepta un viaje válido, lo aplana y conserva el orden del documento', () => {
    const trip = loadTrip(makeTrip());

    expect(trip.stops.map((stop) => stop.id)).toEqual(['a', 'b', 'c']);
    expect(trip.stops.map((stop) => stop.chapterId)).toEqual(['norte', 'norte', 'sur']);
    expect(trip.chapters.map((chapter) => chapter.id)).toEqual(['norte', 'sur']);
    expect(trip.startDate).toBe('2023-01-01');
  });

  it('rellena los valores por defecto de photos y arrivalVia', () => {
    const trip = loadTrip(makeTrip());

    expect(trip.stops[0]?.photos).toEqual([]);
    expect(trip.stops[1]?.arrivalVia).toEqual([]);
    expect(trip.stops[2]?.arrivalVia).toEqual([[-10, 25]]);
  });

  it('deriva los días de cada capítulo de sus paradas', () => {
    const trip = loadTrip(makeTrip());

    expect(trip.chapters.map((chapter) => [chapter.dayStart, chapter.dayEnd])).toEqual([
      [1, 11],
      [32, 59],
    ]);
  });

  it('el startDate es opcional', () => {
    const { startDate: _omitted, ...withoutStart } = makeTrip();
    expect(loadTrip(withoutStart).startDate).toBeUndefined();
  });

  it('lanza TripDataError, no ZodError', () => {
    expect(() => loadTrip({})).toThrow(TripDataError);
  });

  describe('esquema', () => {
    it('rechaza un country que no sea ISO2 en mayúsculas', () => {
      expect(() => loadTrip(withPatchedStop(0, { country: 'ma' }))).toThrow(/country/);
    });

    it('rechaza coordenadas fuera de rango', () => {
      expect(() => loadTrip(withPatchedStop(0, { coords: [-5, 95] }))).toThrow(/coords/);
    });

    it('rechaza coordenadas que no sean un par', () => {
      expect(() => loadTrip(withPatchedStop(0, { coords: [-5] }))).toThrow(/coords/);
    });

    it('rechaza un startDate que no sea YYYY-MM-DD', () => {
      expect(() => loadTrip({ ...makeTrip(), startDate: '10/01/2023' })).toThrow(/startDate/);
    });

    it.each([0, -1, 1.5])('rechaza un dayStart que no sea un entero desde 1: %s', (dayStart) => {
      expect(() => loadTrip(withPatchedStop(0, { dayStart }))).toThrow(/dayStart/);
    });

    it('rechaza dayStart posterior a dayEnd', () => {
      expect(() => loadTrip(withPatchedStop(0, { dayStart: 5, dayEnd: 2 }))).toThrow(/dayEnd/);
    });

    it('rechaza una foto sin dimensiones', () => {
      const photos = [{ src: '/photos/x.svg', width: 1600 }];
      expect(() => loadTrip(withPatchedStop(0, { photos }))).toThrow(/height/);
    });

    it('acepta el encuadre de una foto y lo deja opcional', () => {
      const photos = [
        { src: '/photos/x.svg', width: 900, height: 1600, focus: '50% 62%' },
        { src: '/photos/y.svg', width: 1600, height: 900 },
      ];
      const trip = loadTrip(withPatchedStop(0, { photos }));
      expect(trip.stops[0]?.photos.map((photo) => photo.focus)).toEqual(['50% 62%', undefined]);
    });

    it('acepta los extremos del encuadre', () => {
      const photos = [{ src: '/photos/x.svg', width: 900, height: 1600, focus: '0% 100%' }];
      expect(() => loadTrip(withPatchedStop(0, { photos }))).not.toThrow();
    });

    it.each(['center', '50%', '50% 62', '50%  62%', '150% 20%', '-5% 20%', '50.5% 20%'])(
      'rechaza un encuadre que no sea "x% y%" de 0 a 100: %s',
      (focus) => {
        const photos = [{ src: '/photos/x.svg', width: 900, height: 1600, focus }];
        expect(() => loadTrip(withPatchedStop(0, { photos }))).toThrow(/focus/);
      },
    );

    it('rechaza un arrivalMode desconocido', () => {
      expect(() => loadTrip(withPatchedStop(1, { arrivalMode: 'teletransporte' }))).toThrow(
        /arrivalMode/,
      );
    });

    it('rechaza un color de capítulo que no sea hex', () => {
      const trip = makeTrip();
      const chapters = trip.chapters.map((chapter) => ({ ...chapter, color: 'naranja' }));
      expect(() => loadTrip({ ...trip, chapters })).toThrow(/color/);
    });

    it('rechaza un viaje sin capítulos', () => {
      expect(() => loadTrip({ ...makeTrip(), chapters: [] })).toThrow(/chapters/);
    });

    it('rechaza un capítulo sin paradas', () => {
      const trip = makeTrip();
      const chapters = [
        ...trip.chapters,
        { id: 'este', title: 'Este', color: '#1d4ed8', stops: [] },
      ];
      expect(() => loadTrip({ ...trip, chapters })).toThrow(/stops/);
    });

    it('rechaza un viaje sin título o con el título vacío', () => {
      const untitled: Partial<TripInput> = makeTrip();
      delete untitled.title;
      expect(() => loadTrip(untitled)).toThrow(/title/);
      expect(() => loadTrip({ ...makeTrip(), title: '' })).toThrow(/title/);
    });
  });

  describe('coherencia', () => {
    it('rechaza ids de parada duplicados nombrando el id', () => {
      const raw = withPatchedStop(1, { id: 'a' });
      expect(() => loadTrip(raw)).toThrow(/más de una parada con el id "a"/);
    });

    it('rechaza ids de capítulo duplicados nombrando el id', () => {
      const trip = makeTrip();
      const chapters = trip.chapters.map((chapter) => ({ ...chapter, id: 'norte' }));
      expect(() => loadTrip({ ...trip, chapters })).toThrow(/más de un capítulo con el id "norte"/);
    });
  });

  describe('llegadas', () => {
    it('rechaza que la primera parada tenga llegada', () => {
      const raw = withPatchedStop(0, { arrivalMode: 'bus' });
      expect(() => loadTrip(raw)).toThrow(/primera parada "a" no puede tener llegada/);
    });

    it('rechaza que la primera parada tenga un arrivalVia', () => {
      const raw = withPatchedStop(0, { arrivalVia: [[0, 0]] });
      expect(() => loadTrip(raw)).toThrow(/primera parada "a" no puede tener llegada/);
    });

    it('rechaza una parada, que no sea la primera, sin arrivalMode', () => {
      const raw = withPatchedStop(2, { arrivalMode: undefined });
      expect(() => loadTrip(raw)).toThrow(/La parada "c" no tiene arrivalMode/);
    });

    it('la primera parada de un capítulo posterior también necesita llegada', () => {
      const raw = withPatchedStop(1, { arrivalMode: undefined });
      expect(() => loadTrip(raw)).toThrow(/La parada "b" no tiene arrivalMode/);
    });
  });
});

describe('fixture de Islandia', () => {
  it('carga y tiene 30 paradas en 6 capítulos', () => {
    expect(fixture.stops).toHaveLength(30);
    expect(fixture.chapters).toHaveLength(6);
  });

  it('empieza el 2026-04-29', () => {
    expect(fixture.startDate).toBe('2026-04-29');
  });

  it('tiene fotos en cada parada, salvo en las de solo dormir o volver', () => {
    const sinFotos = new Set(['vik-camping', 'borgarnes', 'keflavik-regreso']);
    for (const stop of fixture.stops) {
      if (sinFotos.has(stop.id)) continue;
      expect(stop.photos.length, `la parada "${stop.id}" no tiene fotos`).toBeGreaterThan(0);
    }
  });

  it('apunta a ficheros de imagen que existen en public/', async () => {
    const { access } = await import('node:fs/promises');
    const { join } = await import('node:path');

    for (const stop of fixture.stops) {
      for (const photo of stop.photos) {
        const path = join(process.cwd(), 'public', photo.src);
        await expect(access(path), `no existe ${photo.src}`).resolves.toBeUndefined();
      }
    }
  });
});
