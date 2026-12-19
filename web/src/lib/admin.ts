/** Lo que dice el botón de una cuenta y la acción que hará. */
export function userAction(user: { disabled: boolean }): { label: string; action: 'enable' | 'disable' } {
  return user.disabled ? { label: 'Reactivar', action: 'enable' } : { label: 'Desactivar', action: 'disable' };
}
