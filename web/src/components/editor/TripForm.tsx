import { Field, FormError } from '@/components/Field';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { inputClass } from '@/lib/fieldClass';
import { TRIP_TOUCH_ID, visibleTripErrors } from '@/lib/saveAll';
import { kindLabel, type TripKind } from '@/lib/tripList';

/**
 * Los datos del viaje. Lo escrito vive en el store y se guarda con el «Guardar» de la
 * cabecera junto con el itinerario; los errores salen al tocar el campo o al intentar guardar.
 */
export function TripForm() {
  const store = useEditorStoreApi();
  const values = useEditorStore((s) => s.tripValues);
  const touched = useEditorStore((s) => s.touched);
  const reveal = useEditorStore((s) => s.tripRevealErrors);
  const serverFields = useEditorStore((s) => s.tripFields);
  const tripStatus = useEditorStore((s) => s.tripStatus);
  const message = useEditorStore((s) => s.tripMessage);
  const fields = visibleTripErrors(values, touched, reveal, serverFields);
  const { setTripValue } = store.getState();
  const blur = (field: string) => () => store.getState().touch(TRIP_TOUCH_ID, field);

  return (
    <form onSubmit={(e) => e.preventDefault()} className="plate flex flex-col gap-3 p-4" noValidate aria-label="Datos del viaje">
      <h2 className="font-serif text-xl text-title">Datos del viaje</h2>
      <Field label="Título" required maxLength={200} value={values.title} onChange={(e) => setTripValue('title', e.target.value)} onBlur={blur('title')} error={fields['title']} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="trip-description" className="text-sm text-secondary-strong">
          Descripción
        </label>
        <textarea
          id="trip-description"
          className={inputClass}
          rows={3}
          maxLength={2000}
          value={values.description}
          onChange={(e) => setTripValue('description', e.target.value)}
          onBlur={blur('description')}
          aria-invalid={fields['description'] === undefined ? undefined : true}
          aria-describedby={fields['description'] === undefined ? undefined : 'trip-description-error'}
        />
        <p id="trip-description-error" aria-live="polite" className="text-sm text-error">
          {fields['description']}
        </p>
      </div>
      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col gap-1.5 text-sm text-secondary-strong">
          Tipo
          <select className={inputClass} value={values.kind} onChange={(e) => setTripValue('kind', e.target.value as TripKind)}>
            <option value="JOURNEY">{kindLabel('JOURNEY')}</option>
            <option value="TEMPLATE">{kindLabel('TEMPLATE')}</option>
          </select>
        </label>
        <Field label="Fecha de inicio (opcional)" type="date" value={values.startDate} onChange={(e) => setTripValue('startDate', e.target.value)} onBlur={blur('startDate')} error={fields['startDate']} />
      </div>
      <FormError message={tripStatus === 'invalid' || tripStatus === 'failed' || tripStatus === 'unverified' ? message : null} />
      {tripStatus === 'conflict' ? (
        <p role="alert" className="text-sm text-error">
          Alguien ha cambiado el viaje. Se ha leído su versión actual; revisa tus cambios y vuelve a guardar. El itinerario no se toca.
        </p>
      ) : null}
    </form>
  );
}

/** Los campos del formulario que ahora mismo enseñan un error: si hay alguno, el formulario no puede quedarse plegado. */
export function useTripErrorsShown(): boolean {
  return useEditorStore((s) => Object.keys(visibleTripErrors(s.tripValues, s.touched, s.tripRevealErrors, s.tripFields)).length > 0);
}
