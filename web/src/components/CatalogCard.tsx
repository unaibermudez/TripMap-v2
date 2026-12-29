import { useId } from 'react';
import { Link } from 'react-router';
import { AuthorName } from '@/components/AuthorName';
import { Button } from '@/components/Button';
import { CatalogCover } from '@/components/CatalogCover';
import type { Author } from '@/lib/author';
import { entryCover, entryStats, type CardEntry } from '@/lib/catalog';

interface CatalogCardProps {
  entry: CardEntry;
  kind: 'journey' | 'template';
  author?: Author | undefined;
  onDuplicate?: (() => void) | undefined;
}

/** La tarjeta de un viaje público: portada, nombre, tipo, cifras y autor. Lleva al visor. */
export function CatalogCard({ entry, kind, author, onDuplicate }: CatalogCardProps) {
  const titleId = useId();
  return (
    <article aria-labelledby={titleId} className="flex min-w-0 flex-col">
      <Link to={`/t/${entry.slug}`} tabIndex={-1} aria-hidden="true" className="block aspect-[2/1] overflow-hidden rounded-xl bg-raised sm:aspect-[4/3]">
        <CatalogCover trace={entry.trace} route={entry.route} kind={kind} cover={entryCover(entry)} />
      </Link>
      <h3 id={titleId} className="mt-3 line-clamp-3 font-serif text-2xl leading-tight font-medium wrap-anywhere text-title">
        <Link to={`/t/${entry.slug}`} className="hover:underline">
          {entry.title}
        </Link>
      </h3>
      <p className="mt-1.5 text-sm text-secondary">
        <span className={`font-semibold ${kind === 'journey' ? 'text-accent' : 'text-warn'}`}>{kind === 'journey' ? 'Viaje hecho' : 'Itinerario'}</span>
        {entryStats(entry).map((text) => `, ${text}`)}
      </p>
      {author === undefined ? null : <AuthorName author={author} />}
      {onDuplicate === undefined ? null : (
        <Button variant="secondary" size="sm" aria-describedby={titleId} onClick={onDuplicate} className="mt-3 self-start">
          Copiar y editar
        </Button>
      )}
    </article>
  );
}
