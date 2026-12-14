import { describe, expect, it } from 'vitest';
import {
  BASEMAP_LIST,
  basemapById,
  DEFAULT_BASEMAP_ID,
  GLYPHS_URL,
  minimapStyle,
  otherBasemap,
  SATELLITE_BRIGHTNESS_MAX,
} from '@/lib/basemap';
import { contrastRatio } from '@/lib/color';

describe('catálogo de basemaps', () => {
  it('empieza en el satélite', () => {
    expect(DEFAULT_BASEMAP_ID).toBe('satellite');
  });

  it('el satélite va primero en el selector', () => {
    expect(BASEMAP_LIST[0]?.id).toBe('satellite');
    expect(BASEMAP_LIST.some((basemap) => basemap.id === DEFAULT_BASEMAP_ID)).toBe(true);
  });

  it('ofrece el mapa y el satélite, cada uno con su etiqueta', () => {
    expect(BASEMAP_LIST.map((basemap) => basemap.id)).toEqual(['satellite', 'positron']);
    for (const basemap of BASEMAP_LIST) {
      expect(basemap.label.length, `"${basemap.id}" sin etiqueta`).toBeGreaterThan(0);
    }
  });

  it('devuelve cada basemap por su id', () => {
    for (const basemap of BASEMAP_LIST) {
      expect(basemapById(basemap.id)).toBe(basemap);
    }
  });

  it('cada fondo tiene su paleta para la ruta y las paradas', () => {
    const positron = basemapById('positron').palette;
    const satellite = basemapById('satellite').palette;

    expect(satellite.casing).not.toBe(positron.casing);
    expect(satellite.pending).not.toBe(positron.pending);
  });
});

describe('paleta del mapa', () => {
  // Colores de capítulo claros y oscuros, como los que trae el fixture.
  const chapterColors = ['#E2B35C', '#7FB8A4', '#F4F7F8', '#2563EB', '#C2410C'];

  it('en el satélite deja el color del capítulo tal cual', () => {
    const { palette } = basemapById('satellite');

    for (const color of chapterColors) expect(palette.chapterColor(color)).toBe(color);
  });

  it('en Positron oscurece el color del capítulo hasta 3:1 sobre blanco', () => {
    const { palette } = basemapById('positron');

    for (const color of chapterColors) {
      const mapped = palette.chapterColor(color);
      expect(contrastRatio(mapped, '#FFFFFF'), `"${color}" → "${mapped}"`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('style de Positron', () => {
  it('es la URL del style JSON de Carto, sin token', () => {
    const { style } = basemapById('positron');

    expect(style).toBe('https://basemaps.cartocdn.com/gl/positron-gl-style/style.json');
  });
});

describe('style de satélite', () => {
  it('es un style raster completo, con glyphs para la etiqueta y sin sprite', () => {
    const { style } = basemapById('satellite');
    expect(typeof style).not.toBe('string');
    if (typeof style === 'string') return;

    expect(style.version).toBe(8);
    expect(style.glyphs).toBe(GLYPHS_URL);
    expect(style.sprite).toBeUndefined();
    expect(style.layers.length).toBeGreaterThan(0);
    for (const layer of style.layers) {
      expect(layer.type, `la capa "${layer.id}" no es raster`).toBe('raster');
    }
  });

  it('oscurece la foto y atenúa las etiquetas de referencia sin oscurecerlas', () => {
    const { style } = basemapById('satellite');
    if (typeof style === 'string') return;

    const paint = (id: string) => {
      const layer = style.layers.find((candidate) => candidate.id === id);
      return layer !== undefined && 'paint' in layer ? layer.paint : undefined;
    };
    expect(paint('esri-imagery')).toEqual({ 'raster-brightness-max': SATELLITE_BRIGHTNESS_MAX });
    expect(SATELLITE_BRIGHTNESS_MAX).toBeLessThan(1);
    expect(paint('esri-places')).toEqual({ 'raster-opacity': 0.55 });
  });

  it('cada capa apunta a una source declarada', () => {
    const { style } = basemapById('satellite');
    if (typeof style === 'string') return;

    for (const layer of style.layers) {
      expect('source' in layer && typeof layer.source === 'string', `"${layer.id}" sin source`).toBe(
        true,
      );
      if (!('source' in layer) || typeof layer.source !== 'string') continue;
      expect(Object.keys(style.sources)).toContain(layer.source);
    }
  });

  it('pide las teselas a Esri en el orden z/y/x que usa ArcGIS', () => {
    const { style } = basemapById('satellite');
    if (typeof style === 'string') return;

    for (const [id, source] of Object.entries(style.sources)) {
      expect(source.type, `la source "${id}" no es raster`).toBe('raster');
      if (source.type !== 'raster') continue;

      expect(source.tiles?.length, `la source "${id}" no trae teselas`).toBeGreaterThan(0);
      for (const url of source.tiles ?? []) {
        expect(url.startsWith('https://server.arcgisonline.com/'), url).toBe(true);
        expect(url.endsWith('/tile/{z}/{y}/{x}'), url).toBe(true);
      }
    }
  });

  it('lleva la atribución de Esri en cada source, que es su condición de uso', () => {
    const { style } = basemapById('satellite');
    if (typeof style === 'string') return;

    for (const [id, source] of Object.entries(style.sources)) {
      if (source.type !== 'raster') continue;
      expect(source.attribution, `la source "${id}" no atribuye`).toMatch(/Esri/);
    }
  });
});

describe('otherBasemap', () => {
  it('da siempre el que no está activo', () => {
    expect(otherBasemap('satellite').id).toBe('positron');
    expect(otherBasemap('positron').id).toBe('satellite');
  });
});

describe('minimapStyle', () => {
  it('en el satélite deja solo la foto, con su atribución', () => {
    const style = minimapStyle(basemapById('satellite'));
    if (typeof style === 'string') throw new Error('el satélite es un style entero');

    expect(Object.keys(style.sources)).toEqual(['esri-imagery']);
    expect(style.layers.map((layer) => layer.id)).toEqual(['esri-imagery']);
    const imagery = style.sources['esri-imagery'];
    expect(imagery?.type === 'raster' ? imagery.attribution : undefined).toMatch(/Esri/);
  });

  it('no toca el style del satélite del mapa grande', () => {
    minimapStyle(basemapById('satellite'));
    const { style } = basemapById('satellite');
    if (typeof style === 'string') throw new Error('el satélite es un style entero');
    expect(Object.keys(style.sources)).toContain('esri-places');
  });

  it('deja Positron tal cual', () => {
    expect(minimapStyle(basemapById('positron'))).toBe(basemapById('positron').style);
  });
});
