import { coverPath } from '@/lib/catalogCover';

const WIDTH = 240;
const HEIGHT = 180;
const GRID = Array.from({ length: 5 }, (_, i) => i + 1);

interface CatalogCoverProps {
  /** Posiciones `[lng, lat]` de las paradas, en orden. */
  trace: number[][];
  kind: 'journey' | 'template';
}

/**
 * La portada de un viaje sin fotos: su ruta dibujada sobre una cuadrícula tenue.
 * Un viaje hecho va en trazo continuo y verde; un itinerario, punteado y ámbar.
 * Es decorativa: el nombre del viaje ya está en el texto de al lado.
 */
export function CatalogCover({ trace, kind }: CatalogCoverProps) {
  const cover = coverPath(trace, WIDTH, HEIGHT);
  const stroke = kind === 'journey' ? '#7fd1c4' : '#e8c37a';
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className="block size-full bg-[radial-gradient(120%_100%_at_30%_20%,#17262b,#0c1215_70%)]"
    >
      {GRID.map((i) => (
        <g key={i} stroke="rgb(255 255 255 / 0.05)" fill="none">
          <path d={`M0,${i * 30}H${WIDTH}`} />
          <path d={`M${i * 40},0V${HEIGHT}`} />
        </g>
      ))}
      {cover === null ? null : (
        <>
          <path
            d={cover.d}
            fill="none"
            stroke={stroke}
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={kind === 'template' ? '2 7' : undefined}
          />
          <circle cx={cover.start[0]} cy={cover.start[1]} r={4} fill="#f1f4f5" />
        </>
      )}
    </svg>
  );
}
