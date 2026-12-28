import { DayChips } from '@/components/DayChips';
import { ViewerAccount } from '@/components/SiteHeader';

/** Lo de arriba del mapa en escritorio: los días, a la derecha del panel, y la cuenta. */
export function DesktopTopBar() {
  return (
    <div className="pointer-events-none absolute top-[var(--margin)] right-[var(--margin)] left-[calc(var(--panel-w)+var(--margin))] z-[5] flex items-start gap-3">
      <DayChips arrows className="min-w-0 flex-1" />
      <div className="pointer-events-auto ml-auto shrink-0">
        <ViewerAccount guestClassName="border border-line bg-plate px-5 shadow-[0_4px_16px_rgb(0_0_0/0.35)]" />
      </div>
    </div>
  );
}
