import { useId, type InputHTMLAttributes } from 'react';
import { inputClass } from '@/lib/fieldClass';

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string | undefined;
  /** Texto fijo bajo el campo, como las reglas de lo que admite. */
  hint?: string;
  /** Lo que va escrito dentro del campo, antes de lo que se teclea. */
  prefix?: string;
}

export function Field({ label, error, hint, prefix, ...input }: FieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [hint === undefined ? '' : hintId, error === undefined ? '' : errorId].filter((part) => part !== '').join(' ');
  const control = (
    <input
      id={id}
      className={prefix === undefined ? inputClass : `${inputClass} pl-8`}
      aria-invalid={error === undefined ? undefined : true}
      aria-describedby={describedBy === '' ? undefined : describedBy}
      {...input}
    />
  );
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm text-secondary-strong">
        {label}
      </label>
      {prefix === undefined ? (
        control
      ) : (
        <div className="relative">
          <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">
            {prefix}
          </span>
          {control}
        </div>
      )}
      {hint === undefined ? null : (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      )}
      <p id={errorId} aria-live="polite" className="min-h-0 text-sm text-error">
        {error}
      </p>
    </div>
  );
}

/** Error general de un formulario: `role="alert"` lo anuncia al aparecer. */
export function FormError({ message }: { message: string | null }) {
  return message === null ? null : (
    <p role="alert" className="text-sm text-error">
      {message}
    </p>
  );
}
