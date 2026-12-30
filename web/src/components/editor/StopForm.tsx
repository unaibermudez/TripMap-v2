import { useCallback, useId, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '@/components/Button';
import { Disclosure } from '@/components/editor/Disclosure';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { isWideScreen, keepFocus } from '@/components/editor/focus';
import { PhotosField } from '@/components/editor/PhotosField';
import { PlaceSearch } from '@/components/editor/PlaceSearch';
import { Field } from '@/components/Field';
import { Markdown } from '@/components/Markdown';
import { TravelModeIcon } from '@/components/TravelModeIcon';
import type { StopErrors } from '@/lib/chapterErrors';
import { legLabel } from '@/lib/distances';
import { dayDate, dayOptions, type StopRow } from '@/lib/editorDays';
import { currentLegs } from '@/lib/editorStore';
import { inputClass, textareaClass } from '@/lib/fieldClass';
import { travelModeSchema, type TravelMode } from '@/lib/schema';
import { coordText, numberText, parseNumber, setCoord, type Axis } from '@/lib/stopFields';
import { travelModeHeading } from '@/lib/travel';

/** Los campos que están detrás de «Más opciones»: un error en ellos lo abre. */
const HIDDEN_FIELDS = ['name', 'title', 'country', 'coords', 'dayEnd', 'arrivalMode', 'arrivalVia'] as const;

function isTravelMode(value: string): value is TravelMode {
  return travelModeSchema.safeParse(value).success;
}

/** Un control que no es un `<input>`: su etiqueta, él y su error. */
function Control({ id, label, error, aside, children }: { id: string; label: string; error: string | undefined; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm text-secondary-strong">
          {label}
        </label>
        {aside}
      </div>
      {children}
      <p id={`${id}-error`} aria-live="polite" className="text-sm text-error">
        {error}
      </p>
    </div>
  );
}

function invalidProps(id: string, error: string | undefined) {
  return error === undefined ? {} : { 'aria-invalid': true, 'aria-describedby': `${id}-error` };
}

/** Una parada abierta en la lista: la foto, lo que pasó y el día; lo demás, en «Más opciones». */
export function StopForm({ row: { stop, number, chapter, isFirstInChapter, isLastInChapter }, errors }: { row: StopRow; errors: StopErrors }) {
  const store = useEditorStoreApi();
  const draft = useEditorStore((s) => s.draft);
  const startDate = useEditorStore((s) => s.tripValues.startDate);
  const [preview, setPreview] = useState(false);
  const uid = useId();
  const stopId = stop.id;
  // Un ref estable: el foco se mueve al montar el formulario, no en cada render.
  const focusOnMount = useCallback((element: HTMLDivElement | null) => {
    element?.focus({ preventScroll: true });
    element?.closest('li')?.scrollIntoView({ block: 'nearest' });
  }, []);
  const { updateStop, setStopDay, removeStop, touch } = store.getState();

  const remove = () => {
    flushSync(() => removeStop(stopId));
    const search = document.getElementById('add-stop')?.querySelector('input');
    // En el móvil no se enfoca el buscador, que sacaría el teclado: el foco va a la parada que ocupa el hueco.
    const rows = document.querySelectorAll<HTMLElement>('[id^="stop-row-"]');
    const neighbour = rows[Math.min(number, rows.length) - 1];
    (isWideScreen() ? search : (neighbour ?? search))?.focus();
  };

  return (
    <div
      id={`stop-form-${stopId}`}
      ref={focusOnMount}
      tabIndex={-1}
      role="group"
      aria-label={`Parada ${number}`}
      className="flex flex-col gap-3 pt-1 pb-4 pl-10 outline-none"
    >
      {errors.general === undefined ? null : (
        <p role="alert" className="text-sm text-error">
          {errors.general}
        </p>
      )}
      <PhotosField stopId={stopId} />
      <Control
        id={`${uid}-body`}
        label="Qué pasó aquí"
        error={errors.body}
        aside={
          stop.body.trim() === '' && !preview ? null : (
            <button type="button" aria-pressed={preview} className="min-h-6 cursor-pointer text-sm text-accent hover:underline" onClick={() => setPreview(!preview)}>
              Vista previa
            </button>
          )
        }
      >
        {preview ? (
          <div className="min-h-24 rounded-sm border border-hairline p-3">
            {stop.body.trim() === '' ? <p className="text-sm text-body">Aún no hay texto.</p> : <Markdown body={stop.body} />}
          </div>
        ) : (
          <textarea
            id={`${uid}-body`}
            rows={3}
            className={`${textareaClass} field-sizing-content max-h-96 min-h-24`}
            value={stop.body}
            onChange={(e) => updateStop(stopId, { body: e.target.value })}
            {...invalidProps(`${uid}-body`, errors.body)}
          />
        )}
      </Control>
      <Control id={`${uid}-day`} label="Día" error={errors.dayStart}>
        <select
          id={`${uid}-day`}
          className={inputClass}
          value={stop.dayStart}
          onChange={(e) => {
            const day = Number(e.target.value);
            keepFocus(e.currentTarget, () => setStopDay(stopId, day));
          }}
          {...invalidProps(`${uid}-day`, errors.dayStart)}
        >
          {dayOptions(draft).map((day) => {
            const date = dayDate(startDate, day);
            return (
              <option key={day} value={day}>
                {date === undefined ? day : `${day} · ${date}`}
              </option>
            );
          })}
        </select>
      </Control>

      <Disclosure
        label="Más opciones"
        // Creada en el mapa, le faltan el nombre o el país: que se vea dónde van.
        initiallyOpen={stop.name.trim() === '' || stop.country === ''}
        hasError={HIDDEN_FIELDS.some((field) => errors[field] !== undefined)}
      >
        <Field
          label="Nombre que se ve"
          required
          value={stop.name}
          onChange={(e) => {
            const name = e.target.value;
            // Mientras la parada es nueva y nadie ha tocado el título, es el mismo.
            updateStop(stopId, stop.slug === '' && stop.title === stop.name ? { name, title: name } : { name });
          }}
          onBlur={() => touch(stopId, 'name')}
          error={errors.name}
        />
        <Field label="Título del relato" required value={stop.title} onChange={(e) => updateStop(stopId, { title: e.target.value })} onBlur={() => touch(stopId, 'title')} error={errors.title} />
        <Field
          label="Último día (si te quedaste más de uno)"
          type="number"
          min={1}
          step={1}
          value={numberText(stop.dayEnd ?? undefined)}
          onChange={(e) => updateStop(stopId, { dayEnd: e.target.value === '' ? null : parseNumber(e.target.value) })}
          onBlur={() => touch(stopId, 'dayEnd')}
          error={errors.dayEnd}
        />
        <ArrivalFields row={{ stop, number }} errors={errors} />
        <PlaceFields stop={stop} errors={errors} />
        {draft.chapters.length < 2 ? null : (
          <Control id={`${uid}-chapter`} label="Capítulo" error={undefined}>
            <select
              id={`${uid}-chapter`}
              className={inputClass}
              value={chapter.id}
              onChange={(e) => {
                const target = e.target.value;
                keepFocus(e.currentTarget, () => store.getState().moveStopToChapter(stopId, target));
              }}
            >
              {draft.chapters.map((c, i) => (
                <option key={c.id} value={c.id}>
                  {c.title.trim() === '' ? `Capítulo ${i + 1}` : c.title}
                </option>
              ))}
            </select>
          </Control>
        )}
        <div className="-ml-4 flex flex-wrap">
          <Button variant="ghost" type="button" disabled={isFirstInChapter} aria-label={`Subir la parada ${number}`} onClick={(e) => keepFocus(e.currentTarget, () => store.getState().moveStop(stopId, 'up'))}>
            Subir
          </Button>
          <Button variant="ghost" type="button" disabled={isLastInChapter} aria-label={`Bajar la parada ${number}`} onClick={(e) => keepFocus(e.currentTarget, () => store.getState().moveStop(stopId, 'down'))}>
            Bajar
          </Button>
        </div>
      </Disclosure>
      <button type="button" className="min-h-11 cursor-pointer self-start font-semibold text-error hover:underline" onClick={remove}>
        Quitar parada
      </button>
    </div>
  );
}

/** Cómo se llegó desde la parada anterior; la primera del viaje no tiene llegada. */
function ArrivalFields({ row: { stop, number }, errors }: { row: Pick<StopRow, 'stop' | 'number'>; errors: StopErrors }) {
  const store = useEditorStoreApi();
  const leg = useEditorStore((s) => currentLegs(s)[stop.id]);
  const id = useId();
  if (number === 1) return null;
  const { updateStop } = store.getState();
  return (
    <>
      <Control id={id} label="Llegada en" error={errors.arrivalMode}>
        <div className="flex items-center gap-2 text-ui">
          {stop.arrivalMode === null ? null : <TravelModeIcon mode={stop.arrivalMode} />}
          <select
            id={id}
            className={inputClass}
            value={stop.arrivalMode ?? ''}
            onChange={(e) => {
              const mode = e.target.value;
              updateStop(stop.id, { arrivalMode: isTravelMode(mode) ? mode : null });
            }}
            {...invalidProps(id, errors.arrivalMode)}
          >
            {stop.arrivalMode === null ? <option value="">Elige cómo se llegó</option> : null}
            {travelModeSchema.options.map((mode) => (
              <option key={mode} value={mode}>
                {travelModeHeading(mode)}
              </option>
            ))}
          </select>
        </div>
        {leg === undefined ? null : <p className="text-sm text-body">{legLabel(leg)}</p>}
      </Control>
      {stop.arrivalVia.length === 0 ? null : (
        <div className="flex flex-wrap items-center gap-x-3">
          <span className="text-sm text-body">
            {stop.arrivalVia.length === 1 ? '1 punto intermedio en el tramo de llegada' : `${stop.arrivalVia.length} puntos intermedios en el tramo de llegada`}
          </span>
          <Button variant="ghost" type="button" onClick={() => updateStop(stop.id, { arrivalVia: [] })}>
            Vaciar puntos
          </Button>
          {errors.arrivalVia === undefined ? null : <p className="text-sm text-error">{errors.arrivalVia}</p>}
        </div>
      )}
    </>
  );
}

/** Dónde está: buscándolo, con un clic en el mapa o a mano. */
function PlaceFields({ stop, errors }: { stop: StopRow['stop']; errors: StopErrors }) {
  const store = useEditorStoreApi();
  const placing = useEditorStore((s) => s.placing);
  const { updateStop, touch, startPlacing, cancelPlacing } = store.getState();
  const coordInput = (axis: Axis, label: string) => (
    <Field
      label={label}
      type="number"
      step="any"
      inputMode="decimal"
      value={coordText(stop.coords, axis)}
      onChange={(e) => updateStop(stop.id, { coords: setCoord(stop.coords, axis, e.target.value) })}
      onBlur={() => touch(stop.id, 'coords')}
      aria-invalid={errors.coords === undefined ? undefined : true}
    />
  );
  return (
    <>
      <PlaceSearch stopId={stop.id} />
      <div>
        <Button type="button" aria-pressed={placing} onClick={() => (placing ? cancelPlacing() : startPlacing())}>
          {placing ? 'Cancelar el movimiento' : 'Mover en el mapa'}
        </Button>
      </div>
      <fieldset>
        <legend className="sr-only">Coordenadas</legend>
        <div className="grid grid-cols-2 gap-3">
          {coordInput('lat', 'Latitud (norte-sur)')}
          {coordInput('lon', 'Longitud (este-oeste)')}
        </div>
        <p aria-live="polite" className="text-sm text-error">
          {errors.coords}
        </p>
      </fieldset>
      <Field
        label="País (código de dos letras, como IS)"
        required
        maxLength={2}
        autoCapitalize="characters"
        value={stop.country}
        onChange={(e) => updateStop(stop.id, { country: e.target.value.toUpperCase() })}
        onBlur={() => touch(stop.id, 'country')}
        error={errors.country}
      />
    </>
  );
}
