import { initials } from '@/lib/author';

/** Quién firma el viaje: sus iniciales y el nombre, sin enlace. */
export function AuthorName({ name, className = '' }: { name: string; className?: string }) {
  return (
    <p className={`flex min-w-0 items-center gap-2 text-sm text-body ${className}`}>
      <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-raised-2 text-[11px] font-semibold text-title">
        {initials(name)}
      </span>
      <span className="truncate" title={name}>
        <span className="sr-only">Autor: </span>
        {name}
      </span>
    </p>
  );
}
