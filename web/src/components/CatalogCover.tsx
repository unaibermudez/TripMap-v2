import { mapCover } from '@/lib/catalogCover';
import type { EntryCover } from '@/lib/catalog';

interface CatalogCoverProps {
  /** Posiciones `[lng, lat]` de las paradas, en orden. */
  trace: number[][];
  kind: 'journey' | 'template';
  /** La foto del viaje; sin ella (una plantilla) se pinta una imagen de satélite de la zona con la ruta encima. */
  cover: EntryCover | null;
}

/**
 * La imagen de un viaje en el catálogo. Con foto, la foto; sin ella, el satélite de la zona (el mismo
 * proveedor que el visor) con la ruta dibujada encima y un velo oscuro para que se lea. Es decorativa: el
 * nombre del viaje ya está en el texto de al lado.
 */
export function CatalogCover({ trace, kind, cover }: CatalogCoverProps) {
  if (cover !== null) {
    return (
      <img
        src={cover.src}
        alt=""
        width={cover.width}
        height={cover.height}
        loading="lazy"
        decoding="async"
        className="block size-full bg-raised object-cover"
        style={cover.focus === null ? undefined : { objectPosition: cover.focus }}
      />
    );
  }

  const [width, height] = [800, 600];
  const map = mapCover(trace, width, height);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className={`block size-full bg-raised ${kind === 'journey' ? 'text-accent' : 'text-warn'}`}
    >
      {map === null ? null : (
        <>
          <image href={map.imageUrl} width={width} height={height} preserveAspectRatio="none" />
          <rect width={width} height={height} className="fill-basalt" fillOpacity={0.32} />
          <path d={map.d} fill="none" className="stroke-basalt" strokeOpacity={0.75} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
          <path
            d={map.d}
            fill="none"
            stroke="currentColor"
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={kind === 'template' ? '1 11' : undefined}
          />
          <circle cx={map.start[0]} cy={map.start[1]} r={9} className="fill-title stroke-basalt" strokeOpacity={0.75} strokeWidth={3} />
        </>
      )}
    </svg>
  );
}
