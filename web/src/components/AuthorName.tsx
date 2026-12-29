import { Link } from 'react-router';
import { initials, type Author } from '@/lib/author';

/** Quién firma el viaje: sus iniciales y el nombre, con enlace a su perfil. */
export function AuthorName({ author: { name, username }, className = '' }: { author: Author; className?: string }) {
  const content = (
    <>
      <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-raised-2 text-[11px] font-semibold text-title">
        {initials(name)}
      </span>
      <span className="truncate" title={name}>
        <span className="sr-only">Autor: </span>
        {name}
      </span>
    </>
  );
  const row = 'flex min-h-11 max-w-full min-w-0 items-center gap-2';
  return (
    <p className={`flex min-w-0 text-sm text-body ${className}`}>
      {username === undefined ? (
        <span className={row}>{content}</span>
      ) : (
        <Link to={`/u/${username}`} className={`${row} hover:text-title hover:underline`}>
          {content}
        </Link>
      )}
    </p>
  );
}
