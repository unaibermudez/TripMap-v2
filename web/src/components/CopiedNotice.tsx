import { useEffect, useState } from 'react';

const VISIBLE_MS = 8000;

/** El aviso de que la copia está hecha: flota sobre el mapa y se va solo. */
export function CopiedNotice() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div
      role="status"
      // En móvil, bajo el buscador y los días; en escritorio, sobre el mapa, junto al panel y bajo los días.
      className="pointer-events-none absolute inset-x-3 top-[calc(var(--safe-t)+128px)] z-[4] md:top-[68px] md:right-auto md:left-[calc(var(--panel-w)+16px)]"
    >
      {visible && <p className="rounded-xl bg-title px-3.5 py-3 text-sm font-medium text-basalt shadow-[0_4px_16px_rgb(0_0_0/0.35)]">Copia creada. La tienes en Mis viajes.</p>}
    </div>
  );
}
