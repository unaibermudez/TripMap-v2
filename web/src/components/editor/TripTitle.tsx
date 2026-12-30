import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { DEFAULT_TRIP_TITLE } from '@/lib/newTrip';
import { TRIP_TOUCH_ID, visibleTripErrors } from '@/lib/tripForm';

/** El título del viaje, que se escribe donde se lee. */
export function TripTitle() {
  const store = useEditorStoreApi();
  const title = useEditorStore((s) => s.tripValues.title);
  // Un viaje sin nombre todavía se puede quedar así.
  const required = useEditorStore((s) => s.tripBase?.title !== DEFAULT_TRIP_TITLE);
  const error = useEditorStore((s) => visibleTripErrors(s.tripValues, s.touched, s.tripRevealErrors, s.tripFields, s.tripBase)['title']);
  return (
    <div>
      {/* Un `textarea` para que un título largo se vea entero; no admite saltos de línea. */}
      <textarea
        aria-label="Título del viaje"
        rows={1}
        maxLength={200}
        required={required}
        placeholder="¿Adónde fuisteis?"
        className="field-sizing-content block w-full resize-none border-b border-line bg-transparent pb-3 font-serif text-4xl leading-tight text-title placeholder:text-muted focus-visible:border-accent focus-visible:shadow-[0_1px_0_var(--color-accent)] focus-visible:outline-none"
        value={title}
        onChange={(e) => store.getState().setTripValue('title', e.target.value.replace(/\s*\n\s*/g, ' '))}
        onBlur={() => store.getState().touch(TRIP_TOUCH_ID, 'title')}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          document.getElementById('add-stop')?.querySelector('input')?.focus();
        }}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={error === undefined ? undefined : 'trip-title-error'}
      />
      <p id="trip-title-error" aria-live="polite" className="text-sm text-error">
        {error}
      </p>
    </div>
  );
}
