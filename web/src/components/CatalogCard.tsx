import { Link } from 'react-router';
import { Button } from '@/components/Button';
import { CatalogCover } from '@/components/CatalogCover';
import { Chip } from '@/components/Chip';
import { entryCover, entryStats, entryWhen, type CatalogEntry } from '@/lib/catalog';

/** La tarjeta de un viaje del catálogo: portada, tipo, nombre, cuándo y cifras. Lleva al visor. */
export function CatalogCard({ entry, kind, onDuplicate }: { entry: CatalogEntry; kind: 'journey' | 'template'; onDuplicate?: (() => void) | undefined }) {
  return (
    <article className="group flex flex-col overflow-hidden rounded-lg border border-hairline bg-plate transition-colors hover:border-line">
      <Link to={`/t/${entry.slug}`} tabIndex={-1} aria-hidden="true" className="relative block aspect-[16/10] overflow-hidden bg-raised">
        <CatalogCover trace={entry.trace} route={entry.route} kind={kind} cover={entryCover(entry)} />
        <span className="absolute top-3 left-3 rounded-sm bg-basalt/70">
          <Chip tone={kind === 'journey' ? 'accent' : 'warn'}>{kind === 'journey' ? 'Viaje hecho' : 'Itinerario'}</Chip>
        </span>
      </Link>
      <div className="flex flex-1 flex-col gap-2 px-[18px] pt-4 pb-[18px]">
        <h3 className="font-serif text-2xl leading-tight font-medium text-title">
          <Link to={`/t/${entry.slug}`} className="hover:underline">
            {entry.title}
          </Link>
        </h3>
        <p className="text-sm text-secondary">{entryWhen(entry)}</p>
        <p className="flex flex-wrap gap-x-3.5 gap-y-1 font-mono text-xs text-muted tabular-nums">
          {entryStats(entry).map((text) => (
            <span key={text}>{text}</span>
          ))}
        </p>
        {onDuplicate === undefined ? null : (
          <Button variant="secondary" size="sm" onClick={onDuplicate} className="mt-2 self-start">
            Copiar y editar
          </Button>
        )}
      </div>
    </article>
  );
}
