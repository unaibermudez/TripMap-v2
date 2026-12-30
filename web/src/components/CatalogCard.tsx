import { useId } from 'react';
import { Link } from 'react-router';
import { AuthorName } from '@/components/AuthorName';
import { CatalogCover } from '@/components/CatalogCover';
import { CopyMenu } from '@/components/CopyMenu';
import type { Author } from '@/lib/author';
import { entryCover, entryStats, type CardEntry } from '@/lib/catalog';

interface CatalogCardProps {
  entry: CardEntry;
  /** Una «Idea de viaje» de TripMap; los demás viajes no llevan etiqueta. */
  idea: boolean;
  author?: Author | undefined;
  onDuplicate?: (() => void) | undefined;
}

/** La tarjeta de un viaje público: portada, nombre, cifras y autor. Lleva al visor. */
export function CatalogCard({ entry, idea, author, onDuplicate }: CatalogCardProps) {
  const titleId = useId();
  return (
    <article aria-labelledby={titleId} className="flex min-w-0 flex-col">
      <Link to={`/t/${entry.slug}`} tabIndex={-1} aria-hidden="true" className="block aspect-[2/1] overflow-hidden rounded-xl bg-raised sm:aspect-[4/3]">
        <CatalogCover trace={entry.trace} route={entry.route} idea={idea} cover={entryCover(entry)} />
      </Link>
      <div className="mt-3 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="line-clamp-3 font-serif text-2xl leading-tight font-medium wrap-anywhere text-title">
            <Link to={`/t/${entry.slug}`} className="hover:underline">
              {entry.title}
            </Link>
          </h3>
          <p className="mt-1.5 text-sm text-secondary">
            {idea && <span className="font-semibold text-warn">Idea de viaje</span>}
            {idea && ', '}
            {entryStats(entry).join(', ')}
          </p>
          {author === undefined ? null : <AuthorName author={author} />}
        </div>
        {onDuplicate === undefined ? null : (
          <CopyMenu onDuplicate={onDuplicate} describedBy={titleId} buttonClassName="size-11 border border-line hover:bg-white/5" />
        )}
      </div>
    </article>
  );
}
