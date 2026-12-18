export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const BASE =
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-sm font-sans text-sm font-medium whitespace-nowrap no-underline disabled:cursor-not-allowed disabled:opacity-50';

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-title text-basalt hover:bg-white',
  secondary: 'border border-line bg-raised text-ui hover:bg-raised-2 hover:text-title',
  ghost: 'text-body hover:bg-raised hover:text-title',
  danger: 'border border-error/40 text-error hover:bg-error/10',
};

const SIZE: Record<ButtonSize, string> = {
  sm: 'h-8 px-3',
  md: 'h-10 px-4',
  lg: 'h-12 px-5',
};

/** Clases de un botón o enlace con aspecto de botón (Basalto 2). */
export function buttonClasses(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md'): string {
  return `${BASE} ${VARIANT[variant]} ${SIZE[size]}`;
}
