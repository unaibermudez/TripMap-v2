/** Bloque de esqueleto. La animación se apaga con `prefers-reduced-motion`. */
export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-sm bg-raised motion-reduce:animate-none ${className}`} />;
}

/** Esqueleto con la forma de una lista de filas; `label` es lo que anuncia el lector de pantalla. */
export function SkeletonList({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status" className="flex flex-col gap-3">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-[72px]" />
      ))}
    </div>
  );
}
