/**
 * El `ref` de la miniatura activa, en la tira del relato y en la de la galería:
 * la trae a la vista cuando la tira se desplaza, al cambiar de foto o al
 * montarse. Fuera de los componentes para que sea estable y solo se llame
 * cuando cambia la activa. Espera al siguiente frame porque la galería monta
 * sus miniaturas con el diálogo aún cerrado, sin caja que desplazar: lo abre
 * justo después, en un efecto.
 */
export function revealThumb(element: HTMLButtonElement | null): void {
  if (element === null) return;
  requestAnimationFrame(() => element.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
}
