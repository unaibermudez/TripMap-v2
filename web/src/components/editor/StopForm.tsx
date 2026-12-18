import { useCallback, useId, useState, type ChangeEvent } from 'react';
import { Field } from '@/components/Field';
import { Markdown } from '@/components/Markdown';
import { TravelModeIcon } from '@/components/TravelModeIcon';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { PlaceSearch } from '@/components/editor/PlaceSearch';
import { PhotosField } from '@/components/editor/PhotosField';
import { Button } from '@/components/Button';
import { inputClass, linkClass } from '@/components/SiteHeader';
import type { StopErrors } from '@/lib/chapterErrors';
import { legLabel } from '@/lib/distances';
import { legOf } from '@/lib/editorStore';
import { coordText, numberText, parseNumber, setCoord, type Axis } from '@/lib/stopFields';
import { travelModeHeading } from '@/lib/travel';
import { travelModeSchema, type TravelMode } from '@/lib/schema';

interface StopFormProps {
  stopId: string;
  chapterId: string;
  /** Número de la parada en todo el viaje. */
  number: number;
  isFirstOfTrip: boolean;
  isFirstInChapter: boolean;
  isLastInChapter: boolean;
  errors: StopErrors;
}

function ErrorText({ id, message }: { id: string; message: string | undefined }) {
  return (
    <p id={id} aria-live="polite" className="text-sm text-error">
      {message}
    </p>
  );
}

function isTravelMode(value: string): value is TravelMode {
  return travelModeSchema.safeParse(value).success;
}

export function StopForm({ stopId, chapterId, number, isFirstOfTrip, isFirstInChapter, isLastInChapter, errors }: StopFormProps) {
  const store = useEditorStoreApi();
  const stop = useEditorStore((s) => s.draft.chapters.flatMap((c) => c.stops).find((x) => x.id === stopId));
  const chapters = useEditorStore((s) => s.draft.chapters);
  const placing = useEditorStore((s) => s.placing);
  const leg = useEditorStore((s) => legOf(s, stopId));
  const [confirming, setConfirming] = useState(false);
  const [preview, setPreview] = useState(false);
  const uid = useId();
  // Un ref estable: el foco se mueve al montar el formulario, no en cada render.
  const focusOnMount = useCallback((element: HTMLDivElement | null) => element?.focus(), []);
  if (stop === undefined) return null;

  const { updateStop, moveStop, moveStopToChapter, removeStop, touch } = store.getState();
  const coordInput = (axis: Axis, label: string) => (
    <Field
      label={label}
      type="number"
      step="any"
      inputMode="decimal"
      value={coordText(stop.coords, axis)}
      onChange={(e) => updateStop(stopId, { coords: setCoord(stop.coords, axis, e.target.value) })}
      onBlur={() => touch(stopId, 'coords')}
    />
  );

  return (
    <div
      id={`stop-form-${stopId}`}
      ref={focusOnMount}
      tabIndex={-1}
      role="group"
      aria-label={`Parada ${number}`}
      className="flex flex-col gap-3 border-t border-hairline p-3 outline-none"
    >
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="ghost" type="button" disabled={isFirstInChapter} onClick={() => moveStop(stopId, 'up')} aria-label={`Subir la parada ${number}`}>
          Subir
        </Button>
        <Button size="sm" variant="ghost" type="button" disabled={isLastInChapter} onClick={() => moveStop(stopId, 'down')} aria-label={`Bajar la parada ${number}`}>
          Bajar
        </Button>
        <label className="flex items-center gap-2 text-sm whitespace-nowrap text-secondary-strong">
          Mover a
          <select
            className={`${inputClass} w-auto`}
            value={chapterId}
            onChange={(e) => moveStopToChapter(stopId, e.target.value)}
            aria-label={`Mover la parada ${number} a otro capítulo`}
          >
            {chapters.map((c, i) => (
              <option key={c.id} value={c.id}>
                {`Capítulo ${i + 1}${c.title.trim() === '' ? '' : `: ${c.title}`}`}
              </option>
            ))}
          </select>
        </label>
        {confirming ? null : (
          <Button size="sm" variant="danger" type="button" aria-label={`Borrar la parada ${number}`} onClick={() => setConfirming(true)}>
            Borrar
          </Button>
        )}
      </div>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-3" role="group" aria-label={`Confirmar el borrado de la parada ${number}`}>
          <span className="text-sm text-body">¿Borrar esta parada?</span>
          <Button size="sm" variant="danger" type="button" onClick={() => removeStop(stopId)}>
            Sí, borrar
          </Button>
          <Button size="sm" variant="ghost" type="button" onClick={() => setConfirming(false)}>
            No
          </Button>
        </div>
      ) : null}
      {errors.general === undefined ? null : (
        <p role="alert" className="text-sm text-error">
          {errors.general}
        </p>
      )}

      <Field label="Nombre" required value={stop.name} onChange={(e) => updateStop(stopId, { name: e.target.value })} onBlur={() => touch(stopId, 'name')} error={errors.name} />
      <Field label="Título" required value={stop.title} onChange={(e) => updateStop(stopId, { title: e.target.value })} onBlur={() => touch(stopId, 'title')} error={errors.title} />
      <Field
        label="País (código de dos letras, como IS)"
        required
        maxLength={2}
        autoCapitalize="characters"
        value={stop.country}
        onChange={(e) => updateStop(stopId, { country: e.target.value.toUpperCase() })}
        onBlur={() => touch(stopId, 'country')}
        error={errors.country}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Día de inicio"
          required
          type="number"
          min={1}
          step={1}
          value={numberText(stop.dayStart)}
          onChange={(e) => updateStop(stopId, { dayStart: parseNumber(e.target.value) })}
          onBlur={() => touch(stopId, 'dayStart')}
          error={errors.dayStart}
        />
        <Field
          label="Día de fin (opcional)"
          type="number"
          min={1}
          step={1}
          value={numberText(stop.dayEnd ?? undefined)}
          onChange={(e) => updateStop(stopId, { dayEnd: e.target.value === '' ? null : parseNumber(e.target.value) })}
          onBlur={() => touch(stopId, 'dayEnd')}
          error={errors.dayEnd}
        />
      </div>

      <div data-testid="stop-place-slot">
        <PlaceSearch stopId={stopId} />
      </div>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="text-sm text-secondary-strong">Coordenadas (longitud este-oeste, latitud norte-sur)</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {coordInput('lon', 'Longitud (de -180 a 180)')}
          {coordInput('lat', 'Latitud (de -90 a 90)')}
        </div>
        <div>
          <Button size="sm" variant="secondary"
            type="button"
            aria-pressed={placing}
            onClick={() => (placing ? store.getState().cancelPlacing() : store.getState().startPlacing())}
          >
            {placing ? 'Cancelar el movimiento' : 'Mover en el mapa'}
          </Button>
        </div>
        <ErrorText id={`${uid}-coords-error`} message={errors.coords} />
      </fieldset>

      {isFirstOfTrip ? (
        <p className="text-sm text-body">Es la primera parada del viaje: no tiene llegada.</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${uid}-mode`} className="text-sm text-secondary-strong">
            Modo de llegada
          </label>
          <div className="flex items-center gap-2 text-ui">
            {stop.arrivalMode === null ? null : <TravelModeIcon mode={stop.arrivalMode} />}
            <select
              id={`${uid}-mode`}
              className={`${inputClass} w-auto`}
              value={stop.arrivalMode ?? ''}
              aria-invalid={errors.arrivalMode === undefined ? undefined : true}
              aria-describedby={errors.arrivalMode === undefined ? undefined : `${uid}-mode-error`}
              onChange={(e: ChangeEvent<HTMLSelectElement>) => {
                const mode = e.target.value;
                updateStop(stopId, { arrivalMode: isTravelMode(mode) ? mode : null });
              }}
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
          <ErrorText id={`${uid}-mode-error`} message={errors.arrivalMode} />
        </div>
      )}

      {/* Los puntos intermedios (arrivalVia) se editarán sobre el mapa; aquí solo se cuentan y se pueden vaciar. */}
      {stop.arrivalVia.length === 0 ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-body">
            {stop.arrivalVia.length === 1 ? '1 punto intermedio en el tramo de llegada' : `${stop.arrivalVia.length} puntos intermedios en el tramo de llegada`}
          </span>
          <Button size="sm" variant="ghost" type="button" onClick={() => updateStop(stopId, { arrivalVia: [] })}>
            Vaciar puntos
          </Button>
          <ErrorText id={`${uid}-via-error`} message={errors.arrivalVia} />
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={`${uid}-body`} className="text-sm text-secondary-strong">
            Texto (Markdown)
          </label>
          <div role="tablist" aria-label="Modo del texto" className="flex gap-3">
            <button type="button" role="tab" aria-selected={!preview} className={`${linkClass} ${preview ? '' : 'text-title'}`} onClick={() => setPreview(false)}>
              Escribir
            </button>
            <button type="button" role="tab" aria-selected={preview} className={`${linkClass} ${preview ? 'text-title' : ''}`} onClick={() => setPreview(true)}>
              Vista previa
            </button>
          </div>
        </div>
        {preview ? (
          <div role="tabpanel" aria-label="Vista previa del texto" className="min-h-32 rounded-sm border border-hairline p-3">
            {stop.body.trim() === '' ? <p className="text-sm text-body">Aún no hay texto.</p> : <Markdown body={stop.body} />}
          </div>
        ) : (
          <textarea
            id={`${uid}-body`}
            rows={8}
            className={inputClass}
            value={stop.body}
            aria-invalid={errors.body === undefined ? undefined : true}
            aria-describedby={errors.body === undefined ? undefined : `${uid}-body-error`}
            onChange={(e) => updateStop(stopId, { body: e.target.value })}
          />
        )}
        <ErrorText id={`${uid}-body-error`} message={errors.body} />
      </div>

      <PhotosField stopId={stopId} />
    </div>
  );
}
