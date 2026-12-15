import { Link } from 'react-router';
import { CatalogCover } from '@/components/CatalogCover';
import { entryCover, entryStats, entryWhen, type CatalogEntry } from '@/lib/catalog';

export const tagClass = 'inline-block rounded-[6px] border px-2 py-0.5 font-mono text-[11px] tracking-[0.1em] uppercase';

export function KindTag({ kind }: { kind: 'journey' | 'template' }) {
  return kind === 'journey' ? (
    <span className={`${tagClass} border-[#7fd1c4] text-[#7fd1c4]`}>Hecho</span>
  ) : (
    <span className={`${tagClass} border-[#e8c37a] text-[#e8c37a]`}>Itinerario</span>
  );
}

export function Stats({ entry }: { entry: CatalogEntry }) {
  return (
    <p className="flex flex-wrap gap-x-3.5 gap-y-1 font-mono text-xs text-muted tabular-nums">
      {entryStats(entry).map((text) => (
        <span key={text}>{text}</span>
      ))}
    </p>
  );
}

/** La tarjeta de un viaje del catálogo: portada, nombre, cuándo y cifras. Lleva al visor. */
export function CatalogCard({ entry, kind, onDuplicate }: { entry: CatalogEntry; kind: 'journey' | 'template'; onDuplicate?: (() => void) | undefined }) {
  return (
    <article className="group flex flex-col">
      <Link
        to={`/t/${entry.slug}`}
        className="relative block aspect-[4/3] overflow-hidden rounded-2xl border border-hairline transition-colors group-hover:border-white/25"
      >
        <CatalogCover trace={entry.trace} kind={kind} cover={entryCover(entry)} />
        <span className="absolute top-2.5 left-2.5 rounded-[6px] bg-basalt/85">
          <KindTag kind={kind} />
        </span>
      </Link>
      <h3 className="mt-3 text-[17px] font-semibold text-title">
        <Link to={`/t/${entry.slug}`} className="hover:underline">
          {entry.title}
        </Link>
      </h3>
      <p className="mb-2 text-sm text-secondary">{entryWhen(entry)}</p>
      <Stats entry={entry} />
      {onDuplicate === undefined ? null : (
        <button type="button" onClick={onDuplicate} className="mt-3 cursor-pointer self-start font-mono text-xs tracking-[0.1em] text-[#e8c37a] uppercase underline-offset-2 hover:underline">
          Duplicar con mi fecha
        </button>
      )}
    </article>
  );
}
