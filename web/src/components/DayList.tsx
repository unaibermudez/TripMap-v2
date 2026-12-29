import { withBase } from '@/lib/assets';
import type { DayGroup } from '@/lib/days';
import { thumbSrc } from '@/lib/photos';

interface DayListProps {
  groups: readonly DayGroup[];
  onPick: (index: number) => void;
  /** La parada que se marca: de la que se viene. */
  currentIndex?: number | undefined;
}

/** Las paradas por día, con el capítulo al lado: en la ficha del viaje y en la búsqueda. */
export function DayList({ groups, onPick, currentIndex }: DayListProps) {
  return groups.map((group) => (
    <section key={group.day} aria-label={group.label}>
      <h2 className="px-4 pt-4 pb-1 text-[15px] leading-5 text-secondary">
        <span className="font-semibold text-title">{group.label}</span>
        {/* Con kilómetros, van con el día y lo demás baja: seguido se leería junto. */}
        {group.driving === undefined ? ' ' : ` · ${group.driving}`}
        <span className={group.driving === undefined ? undefined : 'block'}>
          {group.chapters}
          {group.dates !== undefined && ` · ${group.dates}`}
        </span>
      </h2>
      <ul>
        {group.stops.map(({ stop, index }) => {
          const photo = stop.photos[0];
          return (
            <li key={stop.id}>
              <button
                type="button"
                aria-current={index === currentIndex ? 'true' : undefined}
                onClick={() => onPick(index)}
                className="flex w-full cursor-pointer items-center gap-3 px-4 py-1.5 text-left -outline-offset-2 hover:bg-white/5 aria-[current]:bg-white/8"
              >
                <span className="size-12 shrink-0 overflow-hidden rounded-[10px] bg-raised-2">
                  {photo !== undefined && (
                    <img
                      src={withBase(thumbSrc(photo.src))}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="block size-full object-cover"
                      style={{ objectPosition: photo.focus }}
                    />
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-base leading-[22px] font-semibold text-title">{stop.name}</span>
                  <span className="truncate text-[15px] leading-5 text-secondary">{stop.title}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  ));
}
