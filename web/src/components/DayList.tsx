import { withBase } from '@/lib/assets';
import type { DayGroup } from '@/lib/days';
import { arrivalSummary } from '@/lib/panelText';
import { thumbSrc } from '@/lib/photos';

interface DayListProps {
  groups: readonly DayGroup[];
  onPick: (index: number) => void;
  /** La parada que se marca: de la que se viene. */
  currentIndex?: number | undefined;
  /** Con ellas, entre una parada y la siguiente se dice cómo se llegó. */
  legs?: Readonly<Record<string, number>> | undefined;
}

/** Las paradas por día, con el capítulo al lado: en la ficha del viaje y en la búsqueda. */
export function DayList({ groups, onPick, currentIndex, legs }: DayListProps) {
  return groups.map((group) => (
    <section key={group.day} aria-label={group.label}>
      {group.date === undefined ? (
        <h2 className="px-4 pt-4 pb-1 text-[15px] leading-5 text-secondary">
          <span className="font-semibold text-title">{group.label}</span>
          {/* Con kilómetros, van con el día y lo demás baja: seguido se leería junto. */}
          {group.driving === undefined ? ' ' : ` · ${group.driving}`}
          <span className={group.driving === undefined ? undefined : 'block'}>{group.chapters}</span>
        </h2>
      ) : (
        <h2 className="px-4 pt-5 pb-1">
          <span className="block font-serif text-xl leading-[26px] font-medium text-title">{group.date}</span>{' '}
          <span className="mt-0.5 block text-[13px] leading-[18px] text-secondary">
            {[group.label, group.driving, group.chapters].filter(Boolean).join(' · ')}
          </span>
        </h2>
      )}
      <ul>
        {group.stops.map(({ stop, index }) => {
          const photo = stop.photos[0];
          const leg = legs === undefined || index === 0 ? '' : arrivalSummary(index, stop.arrivalMode, legs[stop.id]);
          return (
            <li key={stop.id}>
              {/* La línea de puntos cae bajo el centro de las miniaturas. */}
              {leg !== '' && (
                <p className="relative py-0.5 pr-4 pl-19 text-xs leading-[18px] text-muted before:absolute before:inset-y-0.5 before:left-[39px] before:border-l before:border-dashed before:border-line">
                  {leg}
                </p>
              )}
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
