import { THUMB_BOX, type Thumb } from '@/lib/tripList';

/** La miniatura de un viaje propio: la portada, su trazo o el marcador. El tamaño lo pone `className`. */
export function TripThumb({ thumb, className }: { thumb: Thumb; className: string }) {
  const box = `shrink-0 overflow-hidden rounded-md border border-hairline bg-raised ${className}`;
  if (thumb.kind === 'cover') {
    const { src, width, height, focus } = thumb.cover;
    return (
      <div aria-hidden="true" className={box}>
        <img src={src} alt="" width={width} height={height} loading="lazy" decoding="async" className="block size-full object-cover" style={focus === null ? undefined : { objectPosition: focus }} />
      </div>
    );
  }
  if (thumb.kind === 'trace') {
    return (
      <div aria-hidden="true" className={box}>
        <svg viewBox={`0 0 ${THUMB_BOX.width} ${THUMB_BOX.height}`} fill="none" className="block size-full">
          <path d={thumb.d} className="stroke-accent" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx={thumb.start[0]} cy={thumb.start[1]} r="3.5" className="fill-title" />
        </svg>
      </div>
    );
  }
  return (
    <div aria-hidden="true" className={`${box} flex items-center justify-center`}>
      <svg viewBox="0 0 60 36" fill="none" className="w-3/5">
        <path d="M6 30c10 0 8-12 18-12s8-12 18-12 6 6 12 6" className="stroke-muted" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="2 4" />
        <circle cx="6" cy="30" r="3" className="fill-title" />
        <circle cx="54" cy="12" r="3" className="fill-accent" />
      </svg>
    </div>
  );
}
