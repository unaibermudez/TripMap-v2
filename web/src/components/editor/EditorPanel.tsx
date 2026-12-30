import { useMemo, useState } from 'react';
import { proposalsApi } from '@/api/stopProposals';
import { AddStop } from '@/components/editor/AddStop';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { StopList } from '@/components/editor/StopList';
import { TripOptions } from '@/components/editor/TripOptions';
import { TripTitle } from '@/components/editor/TripTitle';
import { useSuggestOrder } from '@/components/editor/useSuggestOrder';
import { FormError } from '@/components/Field';
import { HeaderMenu, MenuAction } from '@/components/HeaderMenu';
import { Icon } from '@/components/Icon';
import { chapterErrors } from '@/lib/chapterErrors';
import { visibleTripErrors } from '@/lib/saveAll';

const MENU_ITEM = 'h-auto! min-h-11 flex-col items-start! justify-center gap-0! py-1.5';

/** El viaje como se escribe: el título, las paradas por días y el buscador para la siguiente. */
export function EditorPanel({ tripId }: { tripId: string }) {
  const store = useEditorStoreApi();
  const draft = useEditorStore((s) => s.draft);
  const serverErrors = useEditorStore((s) => s.serverErrors);
  const touched = useEditorStore((s) => s.touched);
  const reveal = useEditorStore((s) => s.revealErrors);
  const dirty = useEditorStore((s) => s.dirty);
  const tripStatus = useEditorStore((s) => s.tripStatus);
  const tripMessage = useEditorStore((s) => s.tripMessage);
  const optionsInvalid = useEditorStore((s) => {
    const fields = visibleTripErrors(s.tripValues, s.touched, s.tripRevealErrors, s.tripFields);
    return fields['description'] !== undefined || fields['startDate'] !== undefined;
  });
  const errors = useMemo(() => chapterErrors(draft, serverErrors, { touched, reveal }), [draft, serverErrors, touched, reveal]);
  const proposals = useMemo(() => proposalsApi(tripId), [tripId]);
  const { suggest, result: suggestion } = useSuggestOrder(tripId);
  const [optionsOpen, setOptionsOpen] = useState(false);
  // Un capítulo único solo se edita en las opciones: si trae un error, tiene que verse.
  const only = draft.chapters.length === 1 ? draft.chapters[0] : undefined;
  if (!optionsOpen && (optionsInvalid || (only !== undefined && errors.byChapter[only.id] !== undefined))) setOptionsOpen(true);

  return (
    <div className="px-5 pt-3 pb-16 max-md:pb-[62dvh]">
      <div className="mb-3 flex items-center justify-between gap-3">
        <button
          type="button"
          aria-expanded={optionsOpen}
          aria-controls="trip-options"
          className="-ml-1.5 min-h-11 cursor-pointer px-1.5 text-sm text-secondary hover:text-title"
          onClick={() => setOptionsOpen((value) => !value)}
        >
          Opciones del viaje
        </button>
        <HeaderMenu
          button={<Icon name="more" size={20} />}
          buttonLabel="Más acciones"
          buttonClassName="-mr-2.5 flex size-11 cursor-pointer items-center justify-center rounded-sm text-secondary hover:bg-raised hover:text-title"
        >
          <MenuAction className={MENU_ITEM} onClick={() => void store.getState().openProposals(proposals)}>
            Propuestas desde fotos
          </MenuAction>
          <MenuAction className={`${MENU_ITEM} disabled:cursor-not-allowed disabled:text-muted`} disabled={dirty || draft.chapters.length === 0} onClick={suggest}>
            Sugerir orden
            {dirty ? <span className="text-[13px]">Guarda los cambios para sugerir un orden.</span> : null}
          </MenuAction>
        </HeaderMenu>
      </div>
      <div id="trip-options" hidden={!optionsOpen}>
        <TripOptions errors={errors} />
      </div>
      {suggestion}
      <TripTitle />
      <FormError message={tripStatus === 'invalid' || tripStatus === 'failed' || tripStatus === 'unverified' ? tripMessage : null} />
      {tripStatus === 'conflict' ? (
        <p role="alert" className="text-sm text-error">
          Alguien ha cambiado el viaje. Se ha leído su versión actual; revisa tus cambios y vuelve a guardar. La ruta no se toca.
        </p>
      ) : null}
      {errors.trip.map((message) => (
        <p key={message} role="alert" className="mt-3 text-sm text-error">
          {message}
        </p>
      ))}
      <StopList errors={errors} />
      <AddStop />
    </div>
  );
}
