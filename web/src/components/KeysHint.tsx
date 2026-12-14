import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

const kbd =
  'rounded-[3px] border border-white/18 px-1.5 py-px font-mono text-xs leading-none text-secondary-strong';

/**
 * Pista de escritorio, una sola vez: con las flechas se recorre el viaje. Se
 * va al usarlas (App.tsx) o al cerrarla.
 */
export function KeysHint() {
  const tripStore = useTripStoreApi();
  const show = useTripStore((state) => !state.seenHints.includes('keys'));
  if (!show) return null;

  return (
    <p className="hidden items-center gap-2 px-5 pt-3 text-[13px] text-secondary md:flex">
      <kbd className={kbd}>←</kbd>
      <kbd className={kbd}>→</kbd>
      <span className="flex-1">para moverte por el viaje</span>
      <button
        type="button"
        aria-label="Cerrar la pista"
        onClick={() => tripStore.getState().dismissHint('keys')}
        className="flex size-7 cursor-pointer items-center justify-center rounded-[3px] text-muted hover:bg-white/5 hover:text-title"
      >
        <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden="true" stroke="currentColor" strokeWidth={1.5}>
          <path d="M2 2l8 8M10 2l-8 8" />
        </svg>
      </button>
    </p>
  );
}
