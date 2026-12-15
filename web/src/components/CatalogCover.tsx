import { mapCover } from '@/lib/catalogCover';
import type { EntryCover } from '@/lib/catalog';

interface CatalogCoverProps {
  /** Posiciones `[lng, lat]` de las paradas, en orden. */
  trace: number[][];
  kind: 'journey' | 'template';
  /** La foto del viaje; sin ella (una plantilla) se pinta una imagen de satélite de la zona con la ruta encima. */
  cover: EntryCover | null;
  /** Proporción apaisada, para la portada grande. */
  wide?: boolean;
}

/**
 * La imagen de un viaje en el catálogo. Con foto, la foto; sin ella, el satélite de la zona (el mismo
 * proveedor que el visor) con la ruta dibujada encima y un velo oscuro para que se lea. Es decorativa: el
 * nombre del viaje ya está en el texto de al lado.
 */
export function CatalogCover({ trace, kind, cover, wide = false }: CatalogCoverProps) {
  if (cover !== null) {
    return (
      <img
        src={cover.src}
        alt=""
        width={cover.width}
        height={cover.height}
        loading="lazy"
        decoding="async"
        className="block size-full bg-plate object-cover"
        style={cover.focus === null ? undefined : { objectPosition: cover.focus }}
      />
    );
  }

  const [width, height] = wide ? [960, 540] : [800, 600];
  const map = mapCover(trace, width, height);
  const stroke = kind === 'journey' ? '#7fd1c4' : '#e8c37a';
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className="block size-full bg-[radial-gradient(120%_100%_at_30%_20%,#17262b,#0c1215_70%)]"
    >
      {map === null ? null : (
        <>
          <image href={map.imageUrl} width={width} height={height} preserveAspectRatio="none" />
          <rect width={width} height={height} fill="rgb(8 12 14 / 0.32)" />
          <path d={map.d} fill="none" stroke="rgb(8 12 14 / 0.75)" strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
          <path
            d={map.d}
            fill="none"
            stroke={stroke}
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={kind === 'template' ? '1 11' : undefined}
          />
          <circle cx={map.start[0]} cy={map.start[1]} r={9} fill="#f1f4f5" stroke="rgb(8 12 14 / 0.75)" strokeWidth={3} />
        </>
      )}
    </svg>
  );
}
