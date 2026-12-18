import type { ButtonHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router';
import { buttonClasses, type ButtonSize, type ButtonVariant } from '@/lib/buttonClass';

interface StyleProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant,
  size,
  className,
  type = 'button',
  ...rest
}: StyleProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  const classes = buttonClasses(variant, size);
  return <button type={type} className={className === undefined ? classes : `${classes} ${className}`} {...rest} />;
}

/** Enlace de React Router con el aspecto de `Button`. */
export function ButtonLink({ variant, size, className, ...rest }: StyleProps & LinkProps) {
  const classes = buttonClasses(variant, size);
  return <Link className={className === undefined ? classes : `${classes} ${className}`} {...rest} />;
}
