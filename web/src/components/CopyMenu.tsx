import { HeaderMenu, MenuAction } from '@/components/HeaderMenu';
import { Icon } from '@/components/Icon';

interface CopyMenuProps {
  onDuplicate: () => void;
  /** Lo que explica de qué viaje es o qué pasa al copiarlo. */
  describedBy?: string | undefined;
  /** El color y el borde del botón, según dónde va. */
  buttonClassName: string;
  className?: string;
}

/** El menú «…» de un viaje ajeno, con «Copiar y editar»: en la tarjeta del catálogo y en el visor. */
export function CopyMenu({ onDuplicate, describedBy, buttonClassName, className }: CopyMenuProps) {
  return (
    <HeaderMenu
      floating
      className={`shrink-0 ${className ?? ''}`}
      buttonLabel="Más opciones"
      buttonDescribedBy={describedBy}
      button={<Icon name="more" size={20} />}
      buttonClassName={`flex cursor-pointer items-center justify-center rounded-full text-title ${buttonClassName}`}
    >
      <MenuAction className="min-h-11" aria-describedby={describedBy} onClick={onDuplicate}>
        Copiar y editar
      </MenuAction>
    </HeaderMenu>
  );
}
