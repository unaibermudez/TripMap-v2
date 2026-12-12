import { useState, type FormEvent } from 'react';
import { api } from '@/api/client';
import { Field, FormError } from '@/components/Field';
import { useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { buttonClass, inputClass } from '@/components/SiteHeader';
import { kindLabel, visibilityLabel, type TripKind, type TripVisibility } from '@/lib/tripList';
import {
  buildPatch,
  formValues,
  patchFailure,
  validateTripForm,
  type TripDetails,
  type TripFormValues,
} from '@/lib/tripPatch';

interface TripFormProps {
  trip: TripDetails;
  onSaved: (trip: TripDetails) => void;
}

/** Los datos del viaje se guardan aparte del itinerario: PATCH con If-Match de la versión del store. */
export function TripForm({ trip, onSaved }: TripFormProps) {
  const store = useEditorStoreApi();
  const [saved, setSaved] = useState<TripDetails>(trip);
  const [values, setValues] = useState<TripFormValues>(() => formValues(trip));
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const set = <K extends keyof TripFormValues>(key: K, value: TripFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    setDone(false);
  };

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setError(null);
    setConflict(false);
    setDone(false);
    const invalid = validateTripForm(values);
    setFields(invalid);
    if (Object.keys(invalid).length > 0) return;
    const patch = buildPatch(saved, values);
    if (Object.keys(patch).length === 0) {
      setDone(true);
      return;
    }
    setBusy(true);
    const { data, response, error: body } = await api.PATCH('/api/v1/trips/{id}', {
      params: { path: { id: saved.id }, header: { 'If-Match': store.getState().version } },
      body: patch,
      // El valor por defecto sería application/json; el servidor solo acepta merge patch.
      headers: { 'Content-Type': 'application/merge-patch+json' },
    });
    setBusy(false);
    if (data === undefined) {
      const failure = patchFailure(response.status, body);
      if (failure.kind === 'conflict') setConflict(true);
      else if (failure.kind === 'invalid') {
        setFields(failure.fields);
        setError(failure.message);
      } else setError(failure.message);
      return;
    }
    store.getState().setVersion(response.headers.get('ETag') ?? `"${data.version}"`);
    setSaved(data);
    setValues(formValues(data));
    setDone(true);
    onSaved(data);
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="plate flex flex-col gap-3 p-4" noValidate aria-label="Datos del viaje">
      <h2 className="font-serif text-xl text-title">Datos del viaje</h2>
      <Field label="Título" required maxLength={200} value={values.title} onChange={(e) => set('title', e.target.value)} error={fields['title']} />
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
          onChange={(e) => set('description', e.target.value)}
          aria-invalid={fields['description'] === undefined ? undefined : true}
          aria-describedby={fields['description'] === undefined ? undefined : 'trip-description-error'}
        />
        <p id="trip-description-error" aria-live="polite" className="text-sm text-red-300">
          {fields['description']}
        </p>
      </div>
      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col gap-1.5 text-sm text-secondary-strong">
          Tipo
          <select className={inputClass} value={values.kind} onChange={(e) => set('kind', e.target.value as TripKind)}>
            <option value="JOURNEY">{kindLabel('JOURNEY')}</option>
            <option value="TEMPLATE">{kindLabel('TEMPLATE')}</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm text-secondary-strong">
          Visibilidad
          <select className={inputClass} value={values.visibility} onChange={(e) => set('visibility', e.target.value as TripVisibility)}>
            <option value="PRIVATE">{visibilityLabel('PRIVATE')}</option>
            <option value="LINK">{visibilityLabel('LINK')}</option>
            <option value="PUBLIC">{visibilityLabel('PUBLIC')}</option>
          </select>
        </label>
        <Field label="Fecha de inicio (opcional)" type="date" value={values.startDate} onChange={(e) => set('startDate', e.target.value)} error={fields['startDate']} />
      </div>
      <FormError message={error} />
      {conflict ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-300">
          <span>Alguien ha cambiado el viaje; recarga.</span>
          <button type="button" className={buttonClass} onClick={() => window.location.reload()}>
            Recargar
          </button>
        </div>
      ) : null}
      {done ? (
        <p role="status" className="text-sm text-secondary">
          Datos guardados.
        </p>
      ) : null}
      <div>
        <button type="submit" className={buttonClass} disabled={busy}>
          Guardar datos del viaje
        </button>
      </div>
    </form>
  );
}
